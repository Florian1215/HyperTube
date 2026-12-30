import math

from torrents.models import DefaultTorrent, DownloadMedia

MOVIE_SIZE = {'min': 1.5, 'ideal': 2.5, 'max': 3.5}
EPISODE_SIZE = {'min': 0.3, 'ideal': 1, 'max': 1.5}
MAX_VIDEO_SIZE = 20
SIZE_WEIGHT = 150

STATUS_SCORE = {'completed': 3000, 'transcoding': 2000, 'downloading': 1000, 'error': -1000}
QUALITY_SCORE = {'2160p': 100, '1080p': 70, '720p': 40, '480p': 20}
LANGUAGE_SCORE = {'MULTI': 30, 'TRUEFRENCH': 25, 'FRENCH': 20, 'VOSTFR': 10, 'VO': 0}


def get_video_size(torrent, episode_count):
    if torrent.media.type != 'series' or not (torrent.is_season_pack or torrent.is_complete_pack):
        return torrent.size
    if torrent.is_complete_pack or not episode_count:
        return None
    return torrent.size / episode_count


def get_size_score(video_size, ideal):
    if video_size <= 0:
        return 0
    distance = abs(math.log(video_size / ideal)) / math.log(MAX_VIDEO_SIZE / ideal)
    return SIZE_WEIGHT * (1 - min(1, distance))


def get_best_torrent(torrents, media, season_number=None, episode_number=None, excluded=()):
    torrents = [t for t in torrents if t.id not in excluded] or torrents
    if not torrents:
        return None
    is_series = media.type == 'series'
    target = {'season_number': season_number, 'episode_number': episode_number} if is_series else {'season_number': None, 'episode_number': None}
    default = DefaultTorrent.objects.filter(media=media, **target).first()
    if default is not None and any(t.id == default.torrent_id for t in torrents):
        return next(t for t in torrents if t.id == default.torrent_id)

    season = media.seasons.filter(season_number=season_number).first() if is_series else None
    episode_count = season.episodes.count() if season else 0
    expected = EPISODE_SIZE if is_series else MOVIE_SIZE
    statuses = dict(DownloadMedia.objects.filter(torrent__in=torrents).exclude(is_preview=True, status='error', error=None).values_list('id', 'status'))
    scored = []
    for torrent in torrents:
        video_size = get_video_size(torrent, episode_count)
        status = STATUS_SCORE.get(statuses.get(torrent.get_stream_id(episode_number, season_number)), 0)
        score = (status + (get_size_score(video_size, expected['ideal']) if video_size is not None else 0)
                 + QUALITY_SCORE.get(torrent.quality, 0) + LANGUAGE_SCORE.get(torrent.language, 0)
                 + math.log10(torrent.seeders + 1) * 30)
        scored.append((torrent, video_size, status, score))

    not_too_big = [item for item in scored if item[1] is None or item[1] <= MAX_VIDEO_SIZE]
    if not not_too_big:
        return min(torrents, key=lambda t: t.size)
    in_range = [item for item in not_too_big
                if item[2] > 0 or item[1] is None or expected['min'] <= item[1] <= expected['max']]
    ranked = in_range or not_too_big
    return max(ranked, key=lambda item: item[3])[0]
