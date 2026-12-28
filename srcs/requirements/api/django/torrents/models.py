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


# the episode of a pack, at the end of the id of its stream (Torrent.get_stream_id)
STREAM_EPISODE_RE = re.compile(r'/(?:s(\d+))?e(\d+)$')


# without a request of the player in this time, who waited for the video left. They are sent every 2 seconds,
# but only once a minute by a browser whose tab is in the background
WAITING_TIMEOUT = timedelta(seconds=90)


class FileDeletionError(Exception):
    """Files of a download could not be removed: raised inside the delete transaction, so nothing is deleted."""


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
    # empty for an imported torrent, whose .torrent is saved instead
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
        """Chosen by an admin for a request: the automatic search doesn't find it."""
        return self.file is not None

    @property
    def is_season_pack(self):
        return self.season_number is not None and self.episode_number is None

    @property
    def is_complete_pack(self):
        """Every season of a series in one torrent: saved without a season number."""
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
    # % of the video downloaded
    progress = models.FloatField(default=0)
    # changed by each start: a task that waited too long in the queue doesn't run over the next one
    job = models.CharField(max_length=32, blank=True, default='')
    # the last sign of life of its task: without it for too long, the download is interrupted (expire_inactive_downloads)
    active_at = models.DateTimeField(default=timezone.now)
    size = models.BigIntegerField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_watched_at = models.DateTimeField(default=timezone.now)
    # % watched by the last visitor without an account, when it was started by one: they have no UserHistory
    visitor_pourcent = models.IntegerField(default=0)
    # the last time the download was asked: a click on Watch, or an episode downloaded in advance
    asked_at = models.DateTimeField(null=True, blank=True)
    # the click on Watch of who waits for the video, or waited for it last
    waiting_since = models.DateTimeField(null=True, blank=True)
    # the last time a player waiting for the video asked if it's ready, None once it was told that the download failed
    waited_at = models.DateTimeField(null=True, blank=True)
    # the first time a player loaded the video
    launched_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return self.torrent.title

    @property
    def launch(self):
        """What became of who clicked on Watch: the video was 'launched', they are still 'waiting' for it, or they 'left' before.
        None when nobody waited for it: the next episode downloaded in advance, an import, a failure they were told about."""
        if self.launched_at is not None:
            return 'launched'
        if self.waited_at is None:
            return None
        return 'waiting' if timezone.now() - self.waited_at < WAITING_TIMEOUT else 'left'

    @property
    def left_after(self):
        """The seconds between the click on Watch and the departure, None for who didn't leave before the launch."""
        if self.launch != 'left' or self.waiting_since is None:
            return None
        return max(0, round((self.waited_at - self.waiting_since).total_seconds()))

    def get_episode_numbers(self):
        """The (season, episode) of the stream, (None, None) for a movie."""
        match = STREAM_EPISODE_RE.search(self.id)
        if match is None:
            return self.torrent.season_number, self.torrent.episode_number
        return int(match.group(1)) if match.group(1) else self.torrent.season_number, int(match.group(2))

    def compute_size(self):
        stream_dir = settings.STREAM_DIR / self.id
        return sum(f.stat().st_size for f in stream_dir.rglob('*') if f.is_file())


class StreamSubtitle(models.Model):
    """A subtitle an admin added to a stream, or the delay they gave to one of the video (its content is then empty).
    Kept with the torrent: a stream downloaded again after its expiry has the same subtitles."""
    torrent = models.ForeignKey(Torrent, on_delete=models.CASCADE, related_name='subtitles')
    stream_id = models.CharField()
    # its name in the directory of the stream
    file = models.CharField()
    language = models.CharField(max_length=3, blank=True)
    content = models.TextField(blank=True)
    is_added = models.BooleanField(default=False)
    # in seconds, displayed later when it's positive
    offset = models.FloatField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['stream_id', 'file'], name='unique_stream_subtitle')]

    def __str__(self):
        return f'{self.stream_id}/{self.file}'


class TorrentReplacement(models.Model):
    """A download whose .torrent expired on C411, restarted with another torrent: the clients still following
    the old torrent are sent to the new download."""
    old_stream_id = models.CharField(primary_key=True)
    old_torrent_id = models.CharField(db_index=True)
    download = models.ForeignKey(DownloadMedia, on_delete=models.CASCADE, related_name='replaces')
    season_number = models.IntegerField(default=None, null=True)
    episode_number = models.IntegerField(default=None, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f'{self.old_stream_id} -> {self.download_id}'


class DefaultTorrent(models.Model):
    """The torrent chosen by an admin to replace the automatic selection of a movie or an episode."""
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
    """A movie or a whole season a user asked for: the episodes can't be requested one by one."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='torrent_requests')
    media = models.ForeignKey(Media, on_delete=models.CASCADE, related_name='torrent_requests')
    season = models.ForeignKey('series.Season', on_delete=models.CASCADE, related_name='torrent_requests', null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    available_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f'{self.user} - {self.season or self.media}'

    def get_next_episode(self):
        """The first released episode of the season the user hasn't watched, None when there's none."""
        episodes = self.season.episodes.exclude(history__in=self.user.history.filter(complete=True))
        return next((e for e in episodes.select_related('season').order_by('episode_number') if is_released(e.release_date)), None)


@receiver(post_save, sender='users.UserHistory')
def delete_watched_torrent_requests(sender, instance, **kwargs):
    requests = TorrentRequest.objects.filter(user=instance.user_id, media=instance.media_id)
    if instance.episode_id is not None:
        # an episode watched while the others are still missing: the season is still requested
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
