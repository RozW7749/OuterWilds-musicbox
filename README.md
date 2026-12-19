# musicbox

本地浏览器里的 3D 音乐播放器：夜晚森林里的篝火营地，所有画面由代码生成，风格致敬《星际拓荒》。

- 点收音机：全息面板播放器（封面、歌名、歌手、歌词、进度、音量）
- 点笔记本：当前歌单的曲目表与评语
- 点天上的行星：选歌单（可左右拖动 / 滚轮 / 方向键浏览更多）
- 空格 播放/暂停，← → 切歌，Esc 返回

## 运行

```
npm install
npm run dev      # 开发，默认 http://localhost:5173
npm run build    # 产物在 dist/
```

歌曲与封面放进 `public/music/`、`public/covers/`（不入库，见 .gitignore），并在 `public/library.json` 中登记。
调试参数：`?shot=1`（冻结时间）、`?ui=0`、`?view=main|player|playlist|comment`、`?cam=x,y,z,tx,ty,tz`、`?on=1`、`?scroll=-100`。

美术规格与审查记录见 `docs/`，各阶段参考截图见 `refs/`。
