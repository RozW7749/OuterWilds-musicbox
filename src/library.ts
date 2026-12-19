export interface PlanetStyle {
  color: string;
  feature?: string;
}

export interface Track {
  title: string;
  artist: string;
  file: string;
  cover?: string;
  comment?: string;
  /** 纯文本歌词，或带 [mm:ss.xx] 时间戳的 LRC */
  lyrics?: string;
}

export interface Playlist {
  id: string;
  name: string;
  planet?: PlanetStyle;
  tracks: Track[];
}

/** 内置的兜底曲目：进入页面时自动播放，与用户导入的歌单分开存放（public/default/） */
export const DEFAULT_PLAYLIST: Playlist = {
  id: 'default',
  name: '默认曲目',
  tracks: [{ title: 'Outer Wilds', artist: 'Andrew Prahlow', file: 'default/outer-wilds.mp3', cover: 'default/cover.jpg' }],
};

export interface Library {
  playlists: Playlist[];
}

/** 把 JSON 里的相对路径转成可请求的 URL（兼容中文/空格文件名，兼容 GitHub Pages 子路径）。 */
export function assetUrl(path: string): string {
  const clean = path.replace(/^\/+/, '');
  const encoded = clean.split('/').map(encodeURIComponent).join('/');
  return import.meta.env.BASE_URL + encoded;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function parseTrack(raw: unknown, where: string): Track {
  if (!isRecord(raw) || typeof raw.file !== 'string' || typeof raw.title !== 'string') {
    throw new Error(`${where}: 曲目缺少 title 或 file`);
  }
  return {
    title: raw.title,
    artist: typeof raw.artist === 'string' ? raw.artist : '',
    file: raw.file,
    cover: typeof raw.cover === 'string' && raw.cover ? raw.cover : undefined,
    comment: typeof raw.comment === 'string' && raw.comment ? raw.comment : undefined,
    lyrics: typeof raw.lyrics === 'string' && raw.lyrics ? raw.lyrics : undefined,
  };
}

function parsePlaylist(raw: unknown, index: number): Playlist {
  const where = `playlists[${index}]`;
  if (!isRecord(raw) || typeof raw.name !== 'string' || !Array.isArray(raw.tracks)) {
    throw new Error(`${where}: 歌单缺少 name 或 tracks`);
  }
  const planet = isRecord(raw.planet) && typeof raw.planet.color === 'string'
    ? { color: raw.planet.color, feature: typeof raw.planet.feature === 'string' ? raw.planet.feature : undefined }
    : undefined;
  return {
    id: typeof raw.id === 'string' ? raw.id : `playlist-${index}`,
    name: raw.name,
    planet,
    tracks: raw.tracks.map((t, i) => parseTrack(t, `${where}.tracks[${i}]`)),
  };
}

export async function loadLibrary(url = assetUrl('library.json')): Promise<Library> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (res.status === 404) return { playlists: [] }; // 还没导入过音乐：只有内置曲目
  if (!res.ok) throw new Error(`无法读取 library.json（HTTP ${res.status}）`);
  const raw: unknown = await res.json();
  if (!isRecord(raw) || !Array.isArray(raw.playlists)) {
    throw new Error('library.json 格式错误：缺少 playlists 数组');
  }
  const playlists = raw.playlists.map(parsePlaylist);
  return { playlists };
}
