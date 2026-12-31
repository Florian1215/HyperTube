import re
import shutil
from datetime import timedelta

from django.conf import settings
from django.db import models
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver
from django.utils import timezone

from config.cache import is_released
from medias.models import Media


STREAM_EPISODE_RE = re.compile(r'/(?:s(\d+))?e(\d+)$')


WAITING_TIMEOUT = timedelta(seconds=90)


IN_PROGRESS = ['downloading', 'transcoding']


class FileDeletionError(Exception):
    pass


def remove_dir(path):
    errors = []

    def on_error(func, failed_path, exc):
        if not isinstance(exc, FileNotFoundError):
            errors.append(f'{failed_path}: {exc.strerror or exc}')

    shutil.rmtree(path, onexc=on_error)
    if errors:
        raise FileDeletionError(f'Could not delete the files ({errors[0]}), nothing was deleted.')


class Torrent(models.Model):
    id = models.CharField(primary_key=True)
    media = models.ForeignKey(Media, on_delete=models.CASCADE, related_name='torrents')
    season_number = models.IntegerField(default=None, null=True)
    episode_number = models.IntegerField(default=None, null=True)
    title = models.CharField()
    url = models.URLField(blank=True)
    file = models.BinaryField(null=True)
    size = models.FloatField()
    seeders = models.IntegerField()
    peers = models.IntegerField()
    quality = models.CharField()
    language = models.CharField()
    published_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    STATUS_CHOICES = [
        ('not-downloaded', 'Not downloaded'),
        ('downloading', 'Downloading'),
        ('transcoding', 'Transcoding'),
        ('completed', 'Completed'),
        ('error', 'Error'),
    ]

    magnet = models.TextField(blank=True, null=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='not-downloaded')
    progress = models.FloatField(default=0)
    output_file = models.CharField(max_length=1000, blank=True, null=True)
    error = models.TextField(blank=True, null=True)

    def __str__(self):
        return self.title

    @property
    def is_imported(self):
        return self.file is not None

    @property
    def is_season_pack(self):
        return self.season_number is not None and self.episode_number is None

    @property
    def is_complete_pack(self):
        return self.season_number is None and self.media.type == 'series'

    def get_stream_id(self, episode_number=None, season_number=None):
        if self.is_complete_pack:
            return f'{self.id}/s{season_number}e{episode_number}'
        if self.is_season_pack:
            return f'{self.id}/e{episode_number}'
        return self.id


class DownloadMedia(models.Model):
    id = models.CharField(primary_key=True)
    torrent = models.ForeignKey(Torrent, on_delete=models.CASCADE, related_name='downloaded')
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, related_name='downloads', null=True, blank=True)
    language = models.CharField(max_length=2, default='')
    status = models.CharField(max_length=20, choices=Torrent.STATUS_CHOICES, default='downloading')
    error = models.TextField(blank=True, null=True)
    progress = models.FloatField(default=0)
    job = models.CharField(max_length=32, blank=True, default='')
    active_at = models.DateTimeField(default=timezone.now)
    size = models.BigIntegerField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_watched_at = models.DateTimeField(default=timezone.now)
    visitor_pourcent = models.IntegerField(default=0)
    asked_at = models.DateTimeField(null=True, blank=True)
    waiting_since = models.DateTimeField(null=True, blank=True)
    waited_at = models.DateTimeField(null=True, blank=True)
    launched_at = models.DateTimeField(null=True, blank=True)
    played_seconds = models.IntegerField(null=True, blank=True)
    is_preview = models.BooleanField(default=False)

    def __str__(self):
        return self.torrent.title

    @property
    def launch(self):
        if self.launched_at is not None:
            return 'launched'
        if self.waited_at is None:
            return None
        return 'waiting' if timezone.now() - self.waited_at < WAITING_TIMEOUT else 'left'

    @property
    def left_after(self):
        if self.launch != 'left' or self.waiting_since is None:
            return None
        return max(0, round((self.waited_at - self.waiting_since).total_seconds()))

    def get_episode_numbers(self):
        match = STREAM_EPISODE_RE.search(self.id)
        if match is None:
            return self.torrent.season_number, self.torrent.episode_number
        return int(match.group(1)) if match.group(1) else self.torrent.season_number, int(match.group(2))

    def compute_size(self):
        stream_dir = settings.STREAM_DIR / self.id
        return sum(f.stat().st_size for f in stream_dir.rglob('*') if f.is_file())


class DownloadSettings(models.Model):
    id = models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False)
    automatic_download = models.BooleanField(default=True, help_text='Download the start of a video when its page is opened.')

    class Meta:
        verbose_name = verbose_name_plural = 'download settings'

    def __str__(self):
        return 'Download settings'


class PreviewViewer(models.Model):
    id = models.CharField(primary_key=True, max_length=64)
    download = models.ForeignKey(DownloadMedia, on_delete=models.CASCADE, related_name='viewers')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='previews', null=True)
    opened_at = models.DateTimeField(default=timezone.now)

    def __str__(self):
        return f'{self.download_id} - {self.id}'


class StreamSubtitle(models.Model):
    torrent = models.ForeignKey(Torrent, on_delete=models.CASCADE, related_name='subtitles')
    stream_id = models.CharField()
    file = models.CharField()
    language = models.CharField(max_length=3, blank=True)
    content = models.TextField(blank=True)
    is_added = models.BooleanField(default=False)
    offset = models.FloatField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['stream_id', 'file'], name='unique_stream_subtitle')]

    def __str__(self):
        return f'{self.stream_id}/{self.file}'


class TorrentReplacement(models.Model):
    old_stream_id = models.CharField(primary_key=True)
    old_torrent_id = models.CharField(db_index=True)
    download = models.ForeignKey(DownloadMedia, on_delete=models.CASCADE, related_name='replaces')
    season_number = models.IntegerField(default=None, null=True)
    episode_number = models.IntegerField(default=None, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f'{self.old_stream_id} -> {self.download_id}'


class DefaultTorrent(models.Model):
    media = models.ForeignKey(Media, on_delete=models.CASCADE, related_name='default_torrents')
    season_number = models.IntegerField(default=None, null=True)
    episode_number = models.IntegerField(default=None, null=True)
    torrent = models.ForeignKey(Torrent, on_delete=models.CASCADE, related_name='defaults')

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['media', 'season_number', 'episode_number'], nulls_distinct=False,
                                    name='unique_default_torrent'),
        ]
        permissions = [
            ('can_set_default_torrent', 'Can choose the default torrent of a movie or an episode'),
        ]

    def __str__(self):
        return f'{self.media} - {self.torrent}'


class TorrentRequest(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='torrent_requests')
    media = models.ForeignKey(Media, on_delete=models.CASCADE, related_name='torrent_requests')
    season = models.ForeignKey('series.Season', on_delete=models.CASCADE, related_name='torrent_requests', null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    available_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f'{self.user} - {self.season or self.media}'

    def get_next_episode(self):
        episodes = self.season.episodes.exclude(history__in=self.user.history.filter(complete=True))
        return next((e for e in episodes.select_related('season').order_by('episode_number') if is_released(e.release_date)), None)


@receiver(post_save, sender='users.UserHistory')
def delete_watched_torrent_requests(sender, instance, **kwargs):
    requests = TorrentRequest.objects.filter(user=instance.user_id, media=instance.media_id)
    if instance.episode_id is not None:
        requests = requests.filter(season=instance.episode.season_id, available_at__isnull=False)
    requests.delete()


@receiver(post_delete, sender=DownloadMedia)
def delete_download_files(sender, instance, **kwargs):
    stream_dir = settings.STREAM_DIR / instance.id
    remove_dir(stream_dir)
    if instance.id != instance.torrent_id:
        try:
            stream_dir.parent.rmdir()
        except OSError:
            pass
    if not DownloadMedia.objects.filter(torrent_id=instance.torrent_id).exists():
        remove_dir(settings.TORRENT_DIR / instance.torrent_id)
        Torrent.objects.filter(id=instance.torrent_id).update(status='not-downloaded', progress=0, error=None)
