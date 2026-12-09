import { Menu, Tray, nativeImage } from 'electron';

export interface TrayDeps {
  show: () => void;
  quit: () => void;
}

// 16x16 的绿色圆角方块，避免依赖外部图标文件；打包时再换正式图标。
const ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWklEQVR42u3NMQEAAAgDoJnc6BpjDyQgd2Xm' +
  'fwYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB4A2JfAAHkV0GvAAAAAElFTkSuQmCC';

export function createTray(deps: TrayDeps): Tray {
  const tray = new Tray(nativeImage.createFromDataURL(ICON_DATA_URL));
  tray.setToolTip('mewcode');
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