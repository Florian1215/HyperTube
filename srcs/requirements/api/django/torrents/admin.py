from django.contrib import admin

from torrents.admin_mixins import FileDeletionAdminMixin
from torrents.models import DownloadMedia, DownloadSettings, Torrent, TorrentRequest


@admin.register(Torrent)
class TorrentAdmin(FileDeletionAdminMixin, admin.ModelAdmin):
    list_display = (
        'title',
        'media',
        'quality',
        'language',
        'size',
        'seeders',
        'peers',
        'status',
        'progress',
        'published_at',
    )
    list_filter = ('status', 'quality', 'language')
    search_fields = ('id', 'title', 'media__original_title')
    autocomplete_fields = ('media',)
    readonly_fields = ('created_at',)
    list_select_related = ('media',)
    date_hierarchy = 'created_at'
    ordering = ('-created_at',)
    fieldsets = (
        (None, {
            'fields': ('id', 'media', 'title', 'url', 'magnet'),
        }),
        ('Details', {
            'fields': ('quality', 'language', 'size', 'seeders', 'peers', 'published_at', 'created_at'),
        }),
        ('Download', {
            'fields': ('status', 'progress', 'output_file', 'error'),
        }),
    )


@admin.register(DownloadMedia)
class DownloadMediaAdmin(FileDeletionAdminMixin, admin.ModelAdmin):
    list_display = ('id', 'torrent', 'requested_by', 'size_gb', 'language', 'status', 'created_at', 'last_watched_at')
    search_fields = ('id', 'torrent__title', 'requested_by__username')
    autocomplete_fields = ('torrent', 'requested_by')
    readonly_fields = ('size_gb', 'created_at', 'last_watched_at')
    exclude = ('size',)
    list_select_related = ('torrent', 'requested_by')
    ordering = ('-created_at',)

    @admin.display(description='Size (GB)', ordering='size')
    def size_gb(self, obj):
        size = obj.size
        if size is None:
            size = obj.compute_size()
            if obj.status == 'completed':
                DownloadMedia.objects.filter(id=obj.id).update(size=size)
        return f'{size / 1024 ** 3:.2f}'


@admin.register(DownloadSettings)
class DownloadSettingsAdmin(admin.ModelAdmin):
    list_display = ('__str__', 'automatic_download')

    def has_add_permission(self, request):
        return super().has_add_permission(request) and not DownloadSettings.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(TorrentRequest)
class TorrentRequestAdmin(admin.ModelAdmin):
    list_display = ('user', 'media', 'season', 'created_at', 'available_at')
    search_fields = ('user__username', 'media__original_title')
    autocomplete_fields = ('user', 'media')
    raw_id_fields = ('season',)
    readonly_fields = ('created_at',)
    list_select_related = ('user', 'media', 'season__serie')
