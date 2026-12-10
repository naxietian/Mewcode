import { Menu, Tray, nativeImage } from 'electron';
import { appIconPath } from './assets';

export interface TrayDeps {
  show: () => void;
  quit: () => void;
}

export type TrayLog = (message: string) => void;

export function createTray(deps: TrayDeps, log: TrayLog = () => {}): Tray {
  const icon = appIconPath();
  // 先试 exe 自带图标（Windows 对 HICON 最稳），失败再用资源里的 png。
  let image = nativeImage.createFromPath(process.execPath);
  let source = 'exe';
  if (image.isEmpty()) {
    image = icon ? nativeImage.createFromPath(icon) : nativeImage.createEmpty();
    source = icon ?? '(none)';
  }
  log(`tray icon source=${source} empty=${image.isEmpty()} size=${image.getSize().width}x${image.getSize().height}`);
  if (!image.isEmpty()) image = image.resize({ width: 32, height: 32 });
  const tray = new Tray(image);
  tray.setToolTip('mewcode — 点击显示窗口');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示主窗口', click: deps.show },
      { type: 'separator' },
      { label: '退出', click: deps.quit },
    ]),
  );
  tray.on('click', deps.show);
  log(`tray constructed destroyed=${tray.isDestroyed()}`);
  return tray;
}
