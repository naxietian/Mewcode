import { app, Menu, Tray, nativeImage } from 'electron';
import { appIconPath } from './assets';

export interface TrayDeps {
  show: () => void;
  reload: () => void;
  viewLogs: () => void;
  quit: () => void;
}

export type TrayLog = (message: string) => void;

export function createTray(deps: TrayDeps, log: TrayLog = () => {}): Tray {
  const icon = appIconPath();
  // 先试 exe 自带图标（Windows 对 HICON 最稳），再试 resources/icon.png。
  let image = nativeImage.createFromPath(process.execPath);
  let source = 'exe';
  if (image.isEmpty()) {
    image = icon ? nativeImage.createFromPath(icon) : nativeImage.createEmpty();
    source = icon ?? '(none)';
  }
  log(`tray icon source=${source} empty=${image.isEmpty()} size=${image.getSize().width}x${image.getSize().height}`);
  const tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image.resize({ width: 32, height: 32 }));

  // createFromPath 不会从 exe 里抽图标；空了就用系统图标接口补一张，避免托盘是透明空图。
  if (image.isEmpty()) {
    void app
      .getFileIcon(process.execPath, { size: 'small' })
      .then((img) => {
        if (!tray.isDestroyed() && !img.isEmpty()) tray.setImage(img.resize({ width: 32, height: 32 }));
        log(`tray icon fallback=getFileIcon empty=${img.isEmpty()}`);
      })
      .catch((e: unknown) => log(`tray getFileIcon failed: ${e instanceof Error ? e.message : String(e)}`));
  }

  tray.setToolTip('mewcode — 点击显示窗口');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示主窗口', click: deps.show },
      { label: '重新加载', click: deps.reload },
      { label: '查看日志…', click: deps.viewLogs },
      { type: 'separator' },
      { label: '退出', click: deps.quit },
    ]),
  );
  tray.on('click', deps.show);
  log(`tray constructed destroyed=${tray.isDestroyed()}`);
  return tray;
}