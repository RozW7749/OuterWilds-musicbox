#!/usr/bin/env node
/**
 * 歌单导出工具：把一个音乐文件夹一键整理成 musicbox 的 library.json。
 *
 *   node tools/export-library.mjs "D:\音乐"            （或把文件夹拖到「导出歌单.bat」上）
 *
 * 规则
 *  - 该文件夹下的「一级子文件夹」各是一个歌单，按文件夹名（资源管理器的自然排序）依次映射到天上的行星，
 *    第 1 个是默认的那颗绿色巨行星，之后依次向右；最多 10 个，多出的忽略。
 *  - 一级子文件夹里「直接放着」的音频文件是这个歌单的歌；更深的子文件夹一律忽略；根目录里散放的文件也忽略。
 *  - 歌名 / 歌手 / 封面读取的是音频文件自带的标签（ID3、Vorbis、MP4 等），也就是 Windows 资源管理器
 *    「详细信息」里看到的那些；没有标签时歌名取文件名。没有内嵌封面时，找同文件夹下的 cover / folder / front 图片。
 *  - 歌词：内嵌歌词，或与歌曲同名的 .lrc / .txt 文件。
 *  - 已有 library.json 里的「评语」会按文件路径保留，重新导出不会丢。
 *  - 音频会复制到 public/music/<歌单名>/ ，封面提取到 public/covers/（已存在且大小一致的会跳过）。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseFile } from 'music-metadata';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const AUDIO = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.wma']);
const COVER_NAMES = ['cover', 'folder', 'front', 'album', 'albumart'];
const MAX_PLAYLISTS = 10;

const src = process.argv[2];
if (!src || !fs.existsSync(src) || !fs.statSync(src).isDirectory()) {
  console.error('用法：node tools/export-library.mjs "<音乐文件夹>"\n（把文件夹拖到「导出歌单.bat」上也行）');
  process.exit(1);
}

const natural = (a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' });
const safeName = (s) => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || '_';
const sameFile = (a, b) => fs.existsSync(b) && fs.statSync(b).size === fs.statSync(a).size;

// 旧的评语：按文件路径保留
const libPath = path.join(PUBLIC, 'library.json');
const oldComments = new Map();
try {
  for (const pl of JSON.parse(fs.readFileSync(libPath, 'utf8')).playlists ?? []) {
    for (const t of pl.tracks ?? []) if (t.comment) oldComments.set(t.file, t.comment);
  }
} catch { /* 没有旧库就算了 */ }

fs.mkdirSync(path.join(PUBLIC, 'covers'), { recursive: true });
const coverCache = new Map(); // sha1 → 相对路径

function saveCover(data, mime) {
  const sha = crypto.createHash('sha1').update(data).digest('hex').slice(0, 10);
  if (coverCache.has(sha)) return coverCache.get(sha);
  const ext = /png/i.test(mime ?? '') ? 'png' : /webp/i.test(mime ?? '') ? 'webp' : 'jpg';
  const rel = `covers/${sha}.${ext}`;
  const abs = path.join(PUBLIC, rel);
  if (!fs.existsSync(abs)) fs.writeFileSync(abs, data);
  coverCache.set(sha, rel);
  return rel;
}

function folderCover(dir, files) {
  for (const f of files) {
    const { name, ext } = path.parse(f);
    if (COVER_NAMES.includes(name.toLowerCase()) && /\.(jpe?g|png|webp)$/i.test(ext)) {
      return saveCover(fs.readFileSync(path.join(dir, f)), ext.slice(1));
    }
  }
  return undefined;
}

const subdirs = fs.readdirSync(src, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort(natural);
if (subdirs.length === 0) { console.error('这个文件夹里没有一级子文件夹（每个子文件夹会成为一个歌单）。'); process.exit(1); }
if (subdirs.length > MAX_PLAYLISTS) console.warn(`⚠ 有 ${subdirs.length} 个子文件夹，天上只有 ${MAX_PLAYLISTS} 颗行星，后面的会被忽略：${subdirs.slice(MAX_PLAYLISTS).join('、')}`);

const playlists = [];
for (const name of subdirs.slice(0, MAX_PLAYLISTS)) {
  const dir = path.join(src, name);
  const files = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort(natural);
  const audio = files.filter((f) => AUDIO.has(path.extname(f).toLowerCase()));
  if (audio.length === 0) { console.warn(`⚠ 「${name}」里没有音频文件，已跳过`); continue; }
  const outDir = path.join(PUBLIC, 'music', safeName(name));
  fs.mkdirSync(outDir, { recursive: true });
  const fallbackCover = folderCover(dir, files);
  const tracks = [];
  for (const f of audio) {
    const full = path.join(dir, f);
    let title = path.parse(f).name.replace(/^\d{1,3}[\s._-]+/, '');
    let artist = '';
    let cover = fallbackCover;
    let lyrics;
    try {
      const meta = await parseFile(full);
      const c = meta.common;
      if (c.title) title = c.title;
      artist = c.artist || c.albumartist || '';
      const pic = c.picture?.[0];
      if (pic) cover = saveCover(Buffer.from(pic.data), pic.format);
      const lrc = c.lyrics?.[0];
      if (lrc) lyrics = typeof lrc === 'string' ? lrc : lrc.text;
    } catch (e) { console.warn(`  · 读不出标签：${f}（${e instanceof Error ? e.message : e}），用文件名`); }
    for (const ext of ['.lrc', '.txt']) {
      const side = path.join(dir, path.parse(f).name + ext);
      if (!lyrics && fs.existsSync(side)) lyrics = fs.readFileSync(side, 'utf8');
    }
    const dest = path.join(outDir, f);
    if (!sameFile(full, dest)) fs.copyFileSync(full, dest);
    const file = `music/${safeName(name)}/${f}`;
    const track = { title, artist, file };
    if (cover) track.cover = cover;
    const comment = oldComments.get(file);
    if (comment) track.comment = comment;
    if (lyrics && lyrics.trim()) track.lyrics = lyrics.trim();
    tracks.push(track);
  }
  playlists.push({ id: `playlist-${playlists.length + 1}`, name, tracks });
  console.log(`✔ ${name}：${tracks.length} 首`);
}
if (playlists.length === 0) { console.error('没有导出任何歌单。'); process.exit(1); }
fs.writeFileSync(libPath, JSON.stringify({ playlists }, null, 2) + '\n');
console.log(`\n完成：${playlists.length} 个歌单已写入 public/library.json（第 1 个对应绿色巨行星，依次向右）。刷新页面即可。`);
