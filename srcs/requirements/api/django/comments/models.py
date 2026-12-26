from django.db import models

from medias.models import Media
from users.models import User


class Comment(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='comments')
    media = models.ForeignKey(Media, on_delete=models.CASCADE, related_name='comments')
    content = models.TextField()
    edited = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    # the day of the Letterboxd review this comment comes from (users/letterboxd.py), and the id of its log when it's known
    letterboxd_date = models.DateField(null=True, blank=True)
    letterboxd_id = models.CharField(max_length=64, blank=True, default='')

    def save(self, *args, **kwargs):
        if not self.edited and self.pk:
            old = Comment.objects.get(pk=self.pk)
            if old.content != self.content:
                self.edited = True
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.user.username} - {self.media.original_title}'
