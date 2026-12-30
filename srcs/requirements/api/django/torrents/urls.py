from django.urls import path

from torrents.views import DownloadProgressApiView, PreviewApiView, TorrentsApiView, TorrentFileApiView, TorrentHLSApiView

urlpatterns = [
    path('torrents/<str:torrent_id>/', TorrentsApiView.as_view(), name='torrent'),
    path('torrents/<str:torrent_id>/preview/', PreviewApiView.as_view(), name='torrent-preview'),
    path('torrents/<str:torrent_id>/file/', TorrentFileApiView.as_view(), name='torrent-file'),
    path('downloads/<path:stream_id>/progress/', DownloadProgressApiView.as_view(), name='download-progress'),
    path('stream/<str:torrent_id>/<path:filename>', TorrentHLSApiView.as_view(), name='torrent-hls')
]
