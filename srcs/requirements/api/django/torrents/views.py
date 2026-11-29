import requests
from django.http import FileResponse, Http404, HttpResponse
from django.utils.http import content_disposition_header
from django.utils import timezone
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status

from config import settings
from config.errors import TORRENT_NOT_FOUND, TRANSCODE_SERVER_UNREACHABLE
from config.exceptions import external_service
from torrents.fetch import to_int
from torrents.models import DownloadMedia, Torrent
from torrents.storage import ensure_disk_space
from torrents.tasks import download_and_transcode


def is_transcode_unreachable(error):
    """The transcode server was down: also the raw connection errors saved before they had their own message."""
    if not error:
        return False
    return error == TRANSCODE_SERVER_UNREACHABLE or (
        '/transcode' in error and ('Connection refused' in error or 'Failed to establish a new connection' in error))


class TorrentsApiView(APIView):
    def get_object(self):
        try:
            return Torrent.objects.get(id=self.kwargs['torrent_id'])
        except Torrent.DoesNotExist:
            raise NotFound(TORRENT_NOT_FOUND)

    @staticmethod
    def get_episode(torrent, data):
        """The (season, episode) to stream from a pack: a whole series pack needs both."""
        if torrent.is_complete_pack:
            return to_int(data.get('season_number')), to_int(data.get('episode_number'))
        if torrent.is_season_pack:
            return torrent.season_number, to_int(data.get('episode_number'))
        return None, None

    @staticmethod
    def get_response(torrent, stream_id, download_status, code, error=None):
        return Response({
            'id': torrent.id,
            'status': download_status,
            'stream': f'stream/{stream_id}/stream.m3u8',
            # why the download failed, shown to the user
            'error': error if download_status == 'error' else None,
            # an error that is the same with every torrent: retrying with another one is useless
            'error_code': 'transcode_unreachable' if download_status == 'error' and is_transcode_unreachable(error) else None,
        }, status=code)

    def get(self, request, *args, **kwargs):
        torrent = self.get_object()
        season_number, episode_number = self.get_episode(torrent, request.query_params)
        stream_id = torrent.get_stream_id(episode_number, season_number)
        download = DownloadMedia.objects.filter(id=stream_id).first()
        if download is None:
            return self.get_response(torrent, stream_id, 'not-downloaded', status.HTTP_200_OK)
        return self.get_response(torrent, stream_id, download.status, status.HTTP_200_OK, download.error)

    def post(self, request, *args, **kwargs):
        torrent = self.get_object()
        if getattr(request.user, 'preferred_language', 'vo') == 'vo':
            lang = torrent.media.original_language
        else:
            lang = 'fr'
        season_number, episode_number = self.get_episode(torrent, request.data)
        stream_id = torrent.get_stream_id(episode_number, season_number)
        user = request.user if request.user.is_authenticated else None
        if not DownloadMedia.objects.filter(id=stream_id).exclude(status='error').exists():
            ensure_disk_space(torrent, episode_number)
        download, start = DownloadMedia.objects.get_or_create(id=stream_id, defaults={'torrent': torrent, 'language': lang, 'requested_by': user})
        if not start:
            start = DownloadMedia.objects.filter(id=stream_id, status='error').update(
                status='downloading', language=lang, error=None, requested_by=user) == 1
        if not start:
            return self.get_response(torrent, stream_id, download.status, status.HTTP_200_OK)
        try:
            # stream dirs are created by the transcode service on the host: the API user may not own them,
            # the transcode service clears the old files itself before writing new ones
            (settings.STREAM_DIR / stream_id / 'stream.m3u8').unlink(missing_ok=True)
        except PermissionError:
            pass
        download_and_transcode.delay(torrent.id, lang, episode_number, season_number)
        return self.get_response(torrent, stream_id, 'downloading', status.HTTP_201_CREATED)


class TorrentFileApiView(APIView):
    @staticmethod
    def get(request, torrent_id):
        """The .torrent is downloaded through the API: its url holds the tracker API key."""
        try:
            torrent = Torrent.objects.get(id=torrent_id)
        except Torrent.DoesNotExist:
            raise NotFound(TORRENT_NOT_FOUND)
        with external_service('C411', TORRENT_NOT_FOUND):
            response = requests.get(torrent.url, timeout=30)
            response.raise_for_status()
        return HttpResponse(response.content, content_type='application/x-bittorrent', headers={
            'Content-Disposition': content_disposition_header(True, f'{torrent.title}.torrent'),
        })


class TorrentHLSApiView(APIView):
    @staticmethod
    def get(request, torrent_id, filename):
        base_dir = settings.STREAM_DIR / torrent_id
        file_path = (base_dir / filename).resolve()
        if base_dir.resolve() not in file_path.parents:
            raise Http404()
        if not file_path.is_file():
            raise Http404()
        if file_path.suffix.lower() == '.m3u8':
            stream_id = file_path.parent.relative_to(settings.STREAM_DIR).as_posix()
            DownloadMedia.objects.filter(id=stream_id).update(last_watched_at=timezone.now())
        content_types = {
            '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t',
            '.vtt': 'text/vtt; charset=utf-8', '.json': 'application/json',
        }
        content_type = content_types.get(file_path.suffix.lower(), 'application/octet-stream')
        return FileResponse(open(file_path, 'rb'), content_type=content_type)
