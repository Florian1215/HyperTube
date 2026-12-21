"""The playlists of the native iOS player, built on request from the files of the transcode server.

The menu of the native player only lists the tracks declared in the HLS master playlist, and stream.m3u8 has no
subtitles: the website and the TV app load the .vtt files of tracks.json themselves. These playlists are separate
so that nothing changes for them, and they are not written on disk so that the streams already transcoded have them too.
"""
import json
import re

from django.conf.locale import LANG_INFO
from django.utils.translation import gettext, override

MASTER_PLAYLIST = 'stream.m3u8'
VIDEO_PLAYLIST = 'track_0.m3u8'
NATIVE_PLAYLIST = 'native.m3u8'
NATIVE_NAMES = 'native_names.json'
SUBTITLE_PLAYLIST_RE = re.compile(r'native_sub_(\d+)\.m3u8')
SUBTITLE_SEGMENT_RE = re.compile(r'native_sub_(\d+)_(\d+)\.vtt')
SEGMENT_RE = re.compile(r'#EXTINF:([\d.]+)')
TS_PACKET_SIZE = 188
# the first image is at the very start of the first segment
TS_PROBE_SIZE = TS_PACKET_SIZE * 1000
# Django has no translation of Norwegian, only of Bokmål and Nynorsk
NAMED_LANGUAGES = LANG_INFO.keys() - {'no'}
LABELS = {
    'fr': {'track': 'Piste', 'forced': 'forcés'},
    'en': {'track': 'Track', 'forced': 'forced'},
    'de': {'track': 'Spur', 'forced': 'erzwungen'},
}


def get_native_file(directory, filename):
    """The content of a file of the native player, None when it isn't one or when the stream has no such track."""
    try:
        if filename == NATIVE_PLAYLIST:
            return get_master_playlist(directory)
        if filename == NATIVE_NAMES:
            return json.dumps(get_localized_names(get_tracks(directory)), ensure_ascii=False)
        if match := SUBTITLE_PLAYLIST_RE.fullmatch(filename):
            return get_subtitle_playlist(directory, int(match[1]))
        if match := SUBTITLE_SEGMENT_RE.fullmatch(filename):
            return get_subtitle_segment(directory, int(match[1]), int(match[2]))
    except (FileNotFoundError, IndexError):
        pass
    return None


def get_tracks(directory):
    try:
        tracks = json.loads((directory / 'tracks.json').read_text(encoding='utf-8'))
    except (FileNotFoundError, ValueError):
        tracks = {}
    return {'audio': tracks.get('audio', []), 'subtitles': tracks.get('subtitles', [])}


def get_track_label(track, index, locale):
    """Same label as in the menus of the website: French (VFF, forced)."""
    language = ''
    if track['language'] in NAMED_LANGUAGES:
        with override(locale):
            language = gettext(LANG_INFO[track['language']]['name'])
    details = [track['title']] if track['title'] and track['title'].lower() != language.lower() else []
    if track.get('forced'):
        details.append(LABELS[locale]['forced'])
    if not language:
        # iOS adds the name of the language, when there is one, to a label without it
        return ', '.join(details) or f'{LABELS[locale]["track"]} {index + 1}'
    return f'{language} ({", ".join(details)})' if details else language


def get_names(tracks):
    """The label of each track in every locale. The names of the tracks of a playlist must be unique."""
    names = []
    for index, track in enumerate(tracks):
        labels = {locale: re.sub(r'\s+', ' ', get_track_label(track, index, locale)).replace('"', "'") for locale in LABELS}
        if any(labels['en'] == other['en'] for other in names):
            labels = {locale: f'{label} {index + 1}' for locale, label in labels.items()}
        names.append(labels)
    return names


def get_localized_names(tracks):
    # iOS names by itself a track that only has a language unknown to Django
    return {
        labels['en']: labels for kind in tracks.values() for track, labels in zip(kind, get_names(kind))
        if not track['language'] or track['language'] in NAMED_LANGUAGES or track['title'] or track.get('forced')
    }


def get_media_line(kind, group, name, track, uri, default=False, autoselect=True):
    attributes = [f'TYPE={kind}', f'GROUP-ID="{group}"', f'NAME="{name}"']
    if track['language']:
        attributes.append(f'LANGUAGE="{track["language"]}"')
    attributes += [f'DEFAULT={"YES" if default else "NO"}', f'AUTOSELECT={"YES" if autoselect else "NO"}', f'URI="{uri}"']
    return '#EXT-X-MEDIA:' + ','.join(attributes)


def get_master_playlist(directory):
    master = (directory / MASTER_PLAYLIST).read_text(encoding='utf-8')
    if '#EXT-X-STREAM-INF' not in master:
        # the tracks of the source could not be read: this is the playlist of the video itself
        return master
    tracks = get_tracks(directory)
    lines = [
        '#EXTM3U',
        '#EXT-X-VERSION:4',
        # a stream still being transcoded is a live one, that would start at its end
        '#EXT-X-START:TIME-OFFSET=0',
        # iOS replaces the names of the tracks by their language, unless they are localized
        f'#EXT-X-SESSION-DATA:DATA-ID="_hls.localized-rendition-names",FORMAT=JSON,URI="{NATIVE_NAMES}"',
    ]
    stream = 'BANDWIDTH=5000000'
    if tracks['audio']:
        stream += ',AUDIO="audio"'
        for i, (track, name) in enumerate(zip(tracks['audio'], get_names(tracks['audio']))):
            lines.append(get_media_line('AUDIO', 'audio', name['en'], track, f'track_{i + 1}.m3u8', default=track.get('default', False)))
    if tracks['subtitles']:
        stream += ',SUBTITLES="subs"'
        for i, (track, name) in enumerate(zip(tracks['subtitles'], get_names(tracks['subtitles']))):
            # not FORCED=YES: iOS hides these tracks from its menu
            lines.append(get_media_line('SUBTITLES', 'subs', name['en'], track, f'native_sub_{i}.m3u8', autoselect=not track.get('forced')))
    lines += [f'#EXT-X-STREAM-INF:{stream},CLOSED-CAPTIONS=NONE', VIDEO_PLAYLIST]
    return '\n'.join(lines) + '\n'


def get_subtitle_playlist(directory, track_index):
    """The playlist of the video, with a subtitle segment for each segment of the video."""
    get_subtitle_path(directory, track_index)
    lines = []
    segment = 0
    for line in (directory / VIDEO_PLAYLIST).read_text(encoding='utf-8').splitlines():
        if line and not line.startswith('#'):
            line = f'native_sub_{track_index}_{segment}.vtt'
            segment += 1
        lines.append(line)
    return '\n'.join(lines) + '\n'


def get_subtitle_path(directory, track_index):
    path = directory / get_tracks(directory)['subtitles'][track_index]['file']
    # while transcoding, ffmpeg writes in the .part file and the other one is a copy, late by a few seconds
    part = path.with_name(path.name + '.part')
    path = part if part.is_file() else path
    if not path.is_file():
        raise FileNotFoundError(path)
    return path


def get_subtitle_segment(directory, track_index, segment):
    durations = [float(duration) for duration in SEGMENT_RE.findall((directory / VIDEO_PLAYLIST).read_text(encoding='utf-8'))]
    start = sum(durations[:segment])
    end = start + durations[segment]
    cues = []
    content = get_subtitle_path(directory, track_index).read_text(encoding='utf-8', errors='replace').replace('\r', '')
    # the last cue may still be being written: only the ones followed by an empty line are complete
    for block in re.split(r'\n{2,}', content)[:-1]:
        lines = block.split('\n')
        timing = next((i for i, line in enumerate(lines) if '-->' in line), None)
        if timing is None:
            continue
        cue_start, cue_end = (parse_time(time) for time in lines[timing].split('-->'))
        # a cue over several segments is in each of them
        if cue_start < end and cue_end > start:
            # the styles of ASS subtitles, like {\an8}, are not WebVTT
            cues.append(re.sub(r'\{\\[^}]*\}', '', '\n'.join(lines[timing:])))
    header = f'WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:{get_first_pts(directory)},LOCAL:00:00:00.000'
    return '\n\n'.join([header, *cues]) + '\n'


def parse_time(time):
    """The seconds of a WebVTT time: [hours:]minutes:seconds, the settings of the cue after it are ignored."""
    seconds = 0
    for part in time.split()[0].split(':'):
        seconds = seconds * 60 + float(part)
    return seconds


def get_first_pts(directory):
    """The timestamp of the first image: the MPEG-TS segments don't start at 0, the subtitles do."""
    playlist = (directory / VIDEO_PLAYLIST).read_text(encoding='utf-8')
    first = next((line for line in playlist.splitlines() if line and not line.startswith('#')), None)
    if first is None:
        return 0
    with open(directory / first, 'rb') as file:
        data = file.read(TS_PROBE_SIZE)
    for position in range(0, len(data) - TS_PACKET_SIZE + 1, TS_PACKET_SIZE):
        packet = data[position:position + TS_PACKET_SIZE]
        # the start of a payload only: the header of the image is there
        if packet[0] != 0x47 or not packet[1] & 0x40:
            continue
        payload = 4
        if packet[3] & 0x20:
            payload += 1 + packet[4]
        pes = packet[payload:]
        if len(pes) >= 14 and pes[:3] == b'\x00\x00\x01' and 0xE0 <= pes[3] <= 0xEF and pes[7] & 0x80:
            return (pes[9] >> 1 & 7) << 30 | pes[10] << 22 | (pes[11] >> 1) << 15 | pes[12] << 7 | pes[13] >> 1
    return 0
