import json
import re

import requests
from django.db.models import Value
from django.db.models.functions import Coalesce, Greatest
from django.http import FileResponse, Http404, HttpResponse
from django.utils.http import content_disposition_header
from django.utils import timezone
from rest_framework.exceptions import APIException, NotFound, Throttled
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import serializers, status

from config import settings
from config.errors import ANONYMOUS_DOWNLOAD_LIMIT, TORRENT_NOT_FOUND, TRANSCODE_SERVER_UNREACHABLE
from config.exceptions import external_service
from config.limits import Limit, get_visitor
from torrents.fetch import to_int
from torrents.models import DownloadMedia, Torrent, TorrentReplacement
from torrents.native_hls import MASTER_PLAYLIST, NATIVE_PLAYLIST, get_native_file
from torrents.pack_seasons import recall_season
from torrents.preview import count_preview, has_free_worker, has_preview_left, is_automatic_download_allowed, join_preview, leave_preview, \
    remove_viewer, replace_viewer
from torrents.subtitles import TRACKS_FILE, get_tracks, read_subtitle
from torrents.tasks import UNAVAILABLE_STATUSES, expire_inactive_downloads, get_download_language, start_download
from torrents.viewing import mark_as_viewed

SUBTITLE_FILE_RE = re.compile(r'(?:sub|added)_\w+\.vtt')


ANONYMOUS_DOWNLOADS = Limit('download', 3, 60 * 60)


def is_transcode_unreachable(error):
    if not error:
        return False
    return error == TRANSCODE_SERVER_UNREACHABLE or (
        '/transcode' in error and ('Connection refused' in error or 'Failed to establish a new connection' in error))


def optional_int(value):
    return None if value is None or value == '' else to_int(value)


class TorrentsApiView(APIView):
    def get_target(self, data):
        torrent_id = self.kwargs['torrent_id']
        torrent = Torrent.objects.filter(id=torrent_id).first()
        if torrent is not None:
            season_number, episode_number = self.get_episode(torrent, data)
            stream_ids = [torrent.get_stream_id(episode_number, season_number)]
        else:
            episode_number = optional_int(data.get('episode_number'))
            season_number = self.get_pack_season(torrent_id, data, episode_number)
            stream_ids = [torrent_id, f'{torrent_id}/e{episode_number}', f'{torrent_id}/s{season_number}e{episode_number}']
        replacement = TorrentReplacement.objects.filter(old_stream_id__in=stream_ids).select_related('download__torrent').first()
        if replacement is not None:
            return replacement.download.torrent, replacement.season_number, replacement.episode_number
        if torrent is None:
            raise NotFound(TORRENT_NOT_FOUND)
        return torrent, season_number, episode_number

    def get_pack_season(self, torrent_id, data, episode_number):
        season_number = optional_int(data.get('season_number'))
        return recall_season(self.request, torrent_id, episode_number) if season_number is None else season_number

    def get_episode(self, torrent, data):
        if torrent.is_complete_pack:
            episode_number = to_int(data.get('episode_number'))
            return to_int(self.get_pack_season(torrent.id, data, episode_number)), episode_number
        if torrent.is_season_pack:
            return torrent.season_number, to_int(data.get('episode_number'))
        return None, None

    @staticmethod
    def get_response(torrent, stream_id, download_status, code, error=None, progress=0):
        return Response({
            'id': torrent.id,
            'status': download_status,
            'stream': f'stream/{stream_id}/stream.m3u8',
            'ready': (settings.STREAM_DIR / stream_id / 'stream.m3u8').is_file(),
            'progress': round(progress, 1),
            'error': error if download_status == 'error' else None,
            'error_code': 'transcode_unreachable' if download_status == 'error' and is_transcode_unreachable(error) else None,
        }, status=code)

    def get(self, request, *args, **kwargs):
        expire_inactive_downloads()
        torrent, season_number, episode_number = self.get_target(request.query_params)
        stream_id = torrent.get_stream_id(episode_number, season_number)
        download = DownloadMedia.objects.filter(id=stream_id).first()
        if download is None:
            return self.get_response(torrent, stream_id, 'not-downloaded', status.HTTP_200_OK)
        now = timezone.now()
        DownloadMedia.objects.filter(id=stream_id).update(
            waited_at=None if download.status == 'error' else now, waiting_since=Coalesce('asked_at', now))
        return self.get_response(torrent, stream_id, download.status, status.HTTP_200_OK, download.error, download.progress)

    def post(self, request, *args, **kwargs):
        asked_at = timezone.now()
        expire_inactive_downloads()
        torrent, season_number, episode_number = self.get_target(request.data)
        lang = get_download_language(request.user, torrent.media)
        stream_id = torrent.get_stream_id(episode_number, season_number)
        user = request.user if request.user.is_authenticated else None
        slot = None
        if user is None and not DownloadMedia.objects.filter(id=stream_id, is_preview=False).exclude(status='error').exists():
            slot, wait = ANONYMOUS_DOWNLOADS.take(get_visitor(request))
            if slot is None:
                raise Throttled(wait, ANONYMOUS_DOWNLOAD_LIMIT.format(count=ANONYMOUS_DOWNLOADS.count))
        started = False
        try:
            download, started = start_download(torrent, lang, user, episode_number, season_number)
        finally:
            if slot is not None and not started:
                ANONYMOUS_DOWNLOADS.release(slot)
        DownloadMedia.objects.filter(id=download.id).update(asked_at=asked_at)
        if not started:
            return self.get_response(torrent, stream_id, download.status, status.HTTP_200_OK, download.error, download.progress)
        return self.get_response(torrent, stream_id, 'downloading', status.HTTP_201_CREATED)


class PreviewSerializer(serializers.Serializer):
    viewer = serializers.CharField(max_length=64)


class PreviewApiView(TorrentsApiView):
    http_method_names = ['post', 'delete', 'options']

    def get_viewer(self):
        serializer = PreviewSerializer(data=self.request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data['viewer']

    def start(self, torrent, viewer, episode_number, season_number):
        if not is_automatic_download_allowed() or not has_free_worker():
            return None
        lang = get_download_language(self.request.user, torrent.media)
        try:
            return start_download(torrent, lang, None, episode_number, season_number, viewers=[viewer])[0]
        except APIException:
            return None

    def get_download(self, torrent, viewer, episode_number, season_number):
        user, stream_id = self.request.user, torrent.get_stream_id(episode_number, season_number)
        if not has_preview_left(user, torrent.media):
            return DownloadMedia.objects.filter(id=stream_id, is_preview=False).first()
        download = join_preview(stream_id, viewer) or self.start(torrent, viewer, episode_number, season_number)
        if download is not None and download.is_preview:
            count_preview(user, torrent.media)
        return download

    def post(self, request, *args, **kwargs):
        viewer = self.get_viewer()
        expire_inactive_downloads()
        torrent, season_number, episode_number = self.get_target(request.data)
        download = None
        if request.user.is_authenticated:
            is_current, previous = replace_viewer(request.user, viewer)
            if is_current:
                download = self.get_download(torrent, viewer, episode_number, season_number)
            if previous is not None:
                remove_viewer(previous)
        return Response({
            'status': download.status if download else 'not-downloaded',
            'is_preview': bool(download and download.is_preview),
        })

    def delete(self, request, *args, **kwargs):
        leave_preview(self.get_viewer())
        return Response(status=status.HTTP_204_NO_CONTENT)


class DownloadProgressSerializer(serializers.Serializer):
    pourcent = serializers.IntegerField(min_value=0, max_value=100, required=False)
    played_seconds = serializers.IntegerField(min_value=1, max_value=86400, required=False)

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError('pourcent or played_seconds is required.')
        return attrs


class DownloadProgressApiView(APIView):

    @staticmethod
    def patch(request, stream_id):
        serializer = DownloadProgressSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user if request.user.is_authenticated else None
        downloads = DownloadMedia.objects.filter(id=stream_id, requested_by=user)
        data = serializer.validated_data
        if user is None and 'pourcent' in data:
            downloads.update(visitor_pourcent=data['pourcent'])
        if 'played_seconds' in data:
            updated = downloads.update(launched_at=Coalesce('launched_at', timezone.now()),
                                       played_seconds=Greatest(Coalesce('played_seconds', 0), Value(data['played_seconds'])))
            if updated:
                mark_as_viewed(stream_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


def download_torrent_file(url):
    with external_service('C411', TORRENT_NOT_FOUND):
        response = requests.get(url, timeout=30)
        if response.status_code in UNAVAILABLE_STATUSES:
            raise NotFound(TORRENT_NOT_FOUND)
        response.raise_for_status()
    return response.content


class TorrentFileApiView(APIView):
    @staticmethod
    def get(request, torrent_id):
        try:
            torrent = Torrent.objects.get(id=torrent_id)
        except Torrent.DoesNotExist:
            raise NotFound(TORRENT_NOT_FOUND)
        content = bytes(torrent.file) if torrent.is_imported else download_torrent_file(torrent.url)
        return HttpResponse(content, content_type='application/x-bittorrent', headers={
            'Content-Disposition': content_disposition_header(True, f'{torrent.title}.torrent'),
        })


def get_generated_file(directory, filename, raw=False):
    if filename == TRACKS_FILE:
        tracks = get_tracks(directory)
        return None if tracks is None else json.dumps(tracks)
    if SUBTITLE_FILE_RE.fullmatch(filename):
        try:
            return read_subtitle(directory, filename, raw=raw)
        except FileNotFoundError:
            return None
    return get_native_file(directory, filename)


class TorrentHLSApiView(APIView):
    @staticmethod
    def get(request, torrent_id, filename):
        base_dir = settings.STREAM_DIR / torrent_id
        file_path = (base_dir / filename).resolve()
        if base_dir.resolve() not in file_path.parents:
            raise Http404()
        generated = get_generated_file(file_path.parent, file_path.name, raw='raw' in request.query_params)
        if generated is None and not file_path.is_file():
            raise Http404()
        stream_id = file_path.parent.relative_to(settings.STREAM_DIR).as_posix()
        if file_path.suffix.lower() == '.ts' and 'preview' not in request.query_params:
            mark_as_viewed(stream_id)
        if file_path.suffix.lower() == '.m3u8':
            now = timezone.now()
            DownloadMedia.objects.filter(id=stream_id).update(last_watched_at=now)
            if file_path.name in (MASTER_PLAYLIST, NATIVE_PLAYLIST) and 'preview' not in request.query_params:
                field = 'waited_at' if 'reports_playback' in request.query_params else 'launched_at'
                DownloadMedia.objects.filter(id=stream_id, launched_at__isnull=True).update(**{field: now})
        content_types = {
            '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t',
            '.vtt': 'text/vtt; charset=utf-8', '.json': 'application/json',
        }
        content_type = content_types.get(file_path.suffix.lower(), 'application/octet-stream')
        if generated is not None:
            return HttpResponse(generated, content_type=content_type)
        return FileResponse(open(file_path, 'rb'), content_type=content_type)
