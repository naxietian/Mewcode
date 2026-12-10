import { Menu, Tray, nativeImage } from 'electron';
import { appIconPath } from './assets';

export interface TrayDeps {
  show: () => void;
  quit: () => void;
}

export function createTray(deps: TrayDeps): Tray {
  const icon = appIconPath();
  let image = icon ? nativeImage.createFromPath(icon) : nativeImage.createEmpty();
  // 图标读不到（asar 路径/权限问题）时退回 exe 自带图标，至少能看见托盘。
  if (image.isEmpty()) image = nativeImage.createFromPath(process.execPath);
  if (!image.isEmpty()) image = image.resize({ width: 16, height: 16 });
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