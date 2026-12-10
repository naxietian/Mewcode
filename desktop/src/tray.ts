import { Menu, Tray, nativeImage } from 'electron';
import { appIconPath } from './assets';

export interface TrayDeps {
  show: () => void;
  quit: () => void;
}

export function createTray(deps: TrayDeps): Tray {
  const icon = appIconPath();
  const image = icon
    ? nativeImage.createFromPath(icon).resize({ width: 16, height: 16 })
    : nativeImage.createFromPath(process.execPath);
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
  return tray;
}