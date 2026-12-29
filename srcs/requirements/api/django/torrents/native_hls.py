import json
import re

from django.conf.locale import LANG_INFO
from django.utils.translation import gettext, override

from torrents import subtitles

MASTER_PLAYLIST = 'stream.m3u8'
VIDEO_PLAYLIST = 'track_0.m3u8'
NATIVE_PLAYLIST = 'native.m3u8'
NATIVE_NAMES = 'native_names.json'
SUBTITLE_PLAYLIST_RE = re.compile(r'native_sub_(\d+)\.m3u8')
SUBTITLE_SEGMENT_RE = re.compile(r'native_sub_(\d+)_(\d+)\.vtt')
SEGMENT_RE = re.compile(r'#EXTINF:([\d.]+)')
TS_PACKET_SIZE = 188
TS_PROBE_SIZE = TS_PACKET_SIZE * 1000
NAMED_LANGUAGES = LANG_INFO.keys() - {'no'}
LABELS = {
    'fr': {'track': 'Piste', 'forced': 'forcés'},
    'en': {'track': 'Track', 'forced': 'forced'},
    'de': {'track': 'Spur', 'forced': 'erzwungen'},
}


def get_native_file(directory, filename):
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
    return subtitles.get_tracks(directory) or {'audio': [], 'subtitles': []}


def get_track_label(track, index, locale):
    language = ''
    if track['language'] in NAMED_LANGUAGES:
        with override(locale):
            language = gettext(LANG_INFO[track['language']]['name'])
    details = [track['title']] if track['title'] and track['title'].lower() != language.lower() else []
    if track.get('forced'):
        details.append(LABELS[locale]['forced'])
    if not language:
        return ', '.join(details) or f'{LABELS[locale]["track"]} {index + 1}'
    return f'{language} ({", ".join(details)})' if details else language


def get_names(tracks):
    names = []
    for index, track in enumerate(tracks):
        labels = {locale: re.sub(r'\s+', ' ', get_track_label(track, index, locale)).replace('"', "'") for locale in LABELS}
        if any(labels['en'] == other['en'] for other in names):
            labels = {locale: f'{label} {index + 1}' for locale, label in labels.items()}
        names.append(labels)
    return names


def get_localized_names(tracks):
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
        return master
    tracks = get_tracks(directory)
    lines = [
        '#EXTM3U',
        '#EXT-X-VERSION:4',
        '#EXT-X-START:TIME-OFFSET=0',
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
            lines.append(get_media_line('SUBTITLES', 'subs', name['en'], track, f'native_sub_{i}.m3u8', autoselect=not track.get('forced')))
    lines += [f'#EXT-X-STREAM-INF:{stream},CLOSED-CAPTIONS=NONE', VIDEO_PLAYLIST]
    return '\n'.join(lines) + '\n'


def get_subtitle_playlist(directory, track_index):
    get_subtitle_content(directory, track_index)
    lines = []
    segment = 0
    for line in (directory / VIDEO_PLAYLIST).read_text(encoding='utf-8').splitlines():
        if line and not line.startswith('#'):
            line = f'native_sub_{track_index}_{segment}.vtt'
            segment += 1
        lines.append(line)
    return '\n'.join(lines) + '\n'


def get_subtitle_content(directory, track_index):
    return subtitles.read_subtitle(directory, get_tracks(directory)['subtitles'][track_index]['file'], live=True)


def get_subtitle_segment(directory, track_index, segment):
    durations = [float(duration) for duration in SEGMENT_RE.findall((directory / VIDEO_PLAYLIST).read_text(encoding='utf-8'))]
    start = sum(durations[:segment])
    end = start + durations[segment]
    cues = []
    content = get_subtitle_content(directory, track_index).replace('\r', '')
    for block in re.split(r'\n{2,}', content)[:-1]:
        lines = block.split('\n')
        timing = next((i for i, line in enumerate(lines) if '-->' in line), None)
        if timing is None:
            continue
        cue_start, cue_end = (parse_time(time) for time in lines[timing].split('-->'))
        if cue_start < end and cue_end > start:
            cues.append(re.sub(r'\{\\[^}]*\}', '', '\n'.join(lines[timing:])))
    header = f'WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:{get_first_pts(directory)},LOCAL:00:00:00.000'
    return '\n\n'.join([header, *cues]) + '\n'


def parse_time(time):
    seconds = 0
    for part in time.split()[0].split(':'):
        seconds = seconds * 60 + float(part)
    return seconds


def get_first_pts(directory):
    playlist = (directory / VIDEO_PLAYLIST).read_text(encoding='utf-8')
    first = next((line for line in playlist.splitlines() if line and not line.startswith('#')), None)
    if first is None:
        return 0
    with open(directory / first, 'rb') as file:
        data = file.read(TS_PROBE_SIZE)
    for position in range(0, len(data) - TS_PACKET_SIZE + 1, TS_PACKET_SIZE):
        packet = data[position:position + TS_PACKET_SIZE]
        if packet[0] != 0x47 or not packet[1] & 0x40:
            continue
        payload = 4
        if packet[3] & 0x20:
            payload += 1 + packet[4]
        pes = packet[payload:]
        if len(pes) >= 14 and pes[:3] == b'\x00\x00\x01' and 0xE0 <= pes[3] <= 0xEF and pes[7] & 0x80:
            return (pes[9] >> 1 & 7) << 30 | pes[10] << 22 | (pes[11] >> 1) << 15 | pes[12] << 7 | pes[13] >> 1
    return 0
