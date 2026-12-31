import random
import uuid

from django.contrib.auth.models import AbstractUser, Permission, UserManager as BaseUserManager
from django.db import models
from django.utils import timezone


class UserManager(BaseUserManager):
    def get_by_natural_key(self, username):
        users = self.filter(username__iexact=username)
        user = users.filter(username=username).first() or users.order_by('id').first()
        if user is None:
            raise self.model.DoesNotExist
        return user


class User(AbstractUser):
    objects = UserManager()

    COLOR_CHOICES = [
        ('yellow', 'Yellow'),
        ('pink', 'Pink'),
        ('green', 'Green'),
        ('purple', 'Purple'),
        ('blue', 'Blue'),
        ('red', 'Red')
    ]

    PREFERRED_LANGUAGE_CHOICES = [
        ('vo', 'Original version'),
        ('vf', 'French version')
    ]

    HISTORY_PUBLIC = 'public'
    HISTORY_FRIENDS = 'friends'
    HISTORY_PRIVATE = 'private'
    HISTORY_VISIBILITY_CHOICES = [
        (HISTORY_PUBLIC, 'Everyone'),
        (HISTORY_FRIENDS, 'Friends: users following each other'),
        (HISTORY_PRIVATE, 'Only the user'),
    ]

    color = models.CharField(max_length=10, choices=COLOR_CHOICES, blank=True)
    profile_picture = models.URLField(null=True, blank=True)
    preferred_language = models.CharField(max_length=2, choices=PREFERRED_LANGUAGE_CHOICES, default='vo')
    history_visibility = models.CharField(max_length=10, choices=HISTORY_VISIBILITY_CHOICES, default=HISTORY_PUBLIC)
    show_own_activity = models.BooleanField(default=False)
    automatic_download = models.BooleanField(default=True, help_text='Download the start of a video when this user opens its page.')
    created_at = models.DateTimeField(auto_now_add=True)
    sessions_closed_at = models.DateTimeField(null=True, blank=True)

    def save(self, *args, **kwargs):
        if not self.color:
            self.color = random.choice([choice[0] for choice in self.COLOR_CHOICES])
        super().save(*args, **kwargs)

    @property
    def perm(self):
        if not self.is_active:
            return ''
        permissions = self.get_all_permissions()
        if self.is_superuser or len(permissions) == Permission.objects.count():
            return 'admin'
        return ','.join(sorted(permissions))

    def __str__(self):
        return self.username


class UserFollow(models.Model):
    follower = models.ForeignKey(User, on_delete=models.CASCADE, related_name='following')
    followed = models.ForeignKey(User, on_delete=models.CASCADE, related_name='followers')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['follower', 'followed'], name='unique_user_follow')
        ]

    def __str__(self):
        return f'{self.follower} -> {self.followed}'


class UserBlock(models.Model):
    blocker = models.ForeignKey(User, on_delete=models.CASCADE, related_name='blocking')
    blocked = models.ForeignKey(User, on_delete=models.CASCADE, related_name='blocked_by')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['blocker', 'blocked'], name='unique_user_block')
        ]

    def __str__(self):
        return f'{self.blocker} blocked {self.blocked}'


class UserHistory(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='history')
    media = models.ForeignKey('medias.Media', on_delete=models.CASCADE, related_name='history')
    episode = models.ForeignKey('series.Episode', on_delete=models.CASCADE, related_name='history', null=True, blank=True)
    progress = models.IntegerField(default=0)
    complete = models.BooleanField(default=False)
    pourcent = models.IntegerField(default=0)
    watched_minutes = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    watched_at = models.DateTimeField(null=True, blank=True)
    rewatch = models.BooleanField(default=False)
    letterboxd_date = models.DateField(null=True, blank=True)
    letterboxd_id = models.CharField(max_length=64, blank=True, default='')

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'media', 'episode'], condition=models.Q(complete=False),
                                    nulls_distinct=False, name='unique_history_in_progress')
        ]

    def __str__(self):
        return f'{self.user} - {self.media}[{self.pourcent}%]'

    def has_been_watched_before(self):
        return UserHistory.objects.filter(user=self.user_id, media=self.media_id, episode=self.episode_id,
                                          complete=True).exclude(id=self.id).exists()


class UserWatchlist(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='watchlist')
    media = models.ForeignKey('medias.Media', on_delete=models.CASCADE, related_name='watchlist')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'media'], name='unique_user_watchlist')
        ]

    def __str__(self):
        return f'{self.user} - {self.media}'


LETTERBOXD_OPINIONS = {'from_letterboxd': True, 'user__letterboxd__isnull': False}


class UserLike(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='likes')
    media = models.ForeignKey('medias.Media', on_delete=models.CASCADE, related_name='likes')
    from_letterboxd = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'media'], name='unique_user_like')
        ]

    def __str__(self):
        return f'{self.user} - {self.media}'


class UserRating(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='ratings')
    media = models.ForeignKey('medias.Media', on_delete=models.CASCADE, related_name='user_ratings')
    half_stars = models.PositiveSmallIntegerField()
    from_letterboxd = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'media'], name='unique_user_rating'),
            models.CheckConstraint(condition=models.Q(half_stars__range=(1, 10)), name='user_rating_range')
        ]

    def __str__(self):
        return f'{self.user} - {self.media} [{self.half_stars / 2}/5]'


class PausedSerie(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='paused_series')
    media = models.ForeignKey('medias.Media', on_delete=models.CASCADE, related_name='paused')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'media'], name='unique_paused_serie')
        ]

    def __str__(self):
        return f'{self.user} - {self.media}'


class LetterboxdAccount(models.Model):
    IDLE = 'idle'
    IMPORTING = 'importing'
    ERROR = 'error'
    STATUS_CHOICES = [(IDLE, 'Idle'), (IMPORTING, 'Importing'), (ERROR, 'Error')]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='letterboxd')
    username = models.CharField(max_length=32)
    seen_ids = models.JSONField(default=list, blank=True)
    seen_likes = models.JSONField(default=list, blank=True)
    seen_reviews = models.JSONField(default=list, blank=True)
    seen_ratings = models.JSONField(default=list, blank=True)
    synced_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=IDLE)
    done = models.IntegerField(default=0)
    total = models.IntegerField(default=0)
    not_found = models.JSONField(default=list, blank=True)
    matches = models.JSONField(default=dict, blank=True)
    imported_at = models.DateTimeField(null=True, blank=True)
    watched_known_at = models.DateTimeField(null=True, blank=True)
    watchlist_known_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'{self.user} - {self.username}'


class LetterboxdFilm(models.Model):
    account = models.ForeignKey(LetterboxdAccount, on_delete=models.CASCADE, related_name='films')
    media = models.ForeignKey('medias.Media', on_delete=models.CASCADE, related_name='letterboxd_films')
    watched = models.BooleanField(default=False)
    in_watchlist = models.BooleanField(default=False)
    log_done_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['account', 'media'], name='unique_letterboxd_film')
        ]

    def __str__(self):
        return f'{self.account} - {self.media}'


class LetterboxdMatch(models.Model):
    user = models.ForeignKey(User, on_delete=models.SET_NULL, related_name='letterboxd_matches', null=True, blank=True)
    film = models.CharField(max_length=300)
    type = models.CharField(max_length=10, choices=[('movies', 'Movie'), ('series', 'Series')])
    tmdb_id = models.IntegerField()
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = 'letterboxd matches'
        constraints = [
            models.UniqueConstraint(fields=['film', 'user'], name='unique_letterboxd_match')
        ]

    def __str__(self):
        return f'{self.film} - {self.type} {self.tmdb_id}'


class UserSession(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='sessions')
    created_at = models.DateTimeField(auto_now_add=True)
    used_at = models.DateTimeField(default=timezone.now)

    def __str__(self):
        return f'{self.user} - {self.created_at:%Y-%m-%d}'


class TvLogin(models.Model):
    code = models.CharField(max_length=8, unique=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='tv_logins', null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    polled_at = models.DateTimeField(auto_now_add=True)


class TvDevice(models.Model):
    device = models.CharField(max_length=64, unique=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='tv_devices')
    polled_at = models.DateTimeField(auto_now=True)
    cast = models.JSONField(null=True, blank=True)
