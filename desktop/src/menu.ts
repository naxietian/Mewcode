import { Menu, type MenuItemConstructorOptions } from 'electron';
import type { ThemeSource } from './config';

export interface MenuDeps {
  onSelectProject: () => void;
  onSetupApiKey: () => void;
  onRestartBackend: () => void;
  onOpenLogs: () => void;
  onViewLogs: () => void;
  onTestTray: () => void;
  onSetTheme: (theme: ThemeSource) => void;
  themeSource: ThemeSource;
  onQuit: () => void;
}

/** 中文菜单；macOS 的 app 菜单单独处理，Windows 直接"文件/视图/帮助"。 */
export function buildMenu(deps: MenuDeps): Menu {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [];

  if (isMac) {
    template.push({
      label: 'mewcode',
      submenu: [{ role: 'about' }, { type: 'separator' }, { label: '退出', accelerator: 'Cmd+Q', click: deps.onQuit }],
    });
  }

  template.push({
    label: '文件',
    submenu: [
      { label: '选择项目目录…', accelerator: 'CmdOrCtrl+O', click: deps.onSelectProject },
      { label: '设置 API Key…', click: deps.onSetupApiKey },
      { type: 'separator' },
      ...(isMac ? [] : [{ label: '退出', accelerator: 'Alt+F4', click: deps.onQuit } as MenuItemConstructorOptions]),
    ],
  });

  template.push({
    label: '视图',
    submenu: [
      { role: 'reload', label: '重新加载' },
      { role: 'toggleDevTools', label: '开发者工具' },
      { type: 'separator' },
      {
        label: '外观',
        submenu: [
          { label: '跟随系统', type: 'radio', checked: deps.themeSource === 'system', click: () => deps.onSetTheme('system') },
          { label: '浅色', type: 'radio', checked: deps.themeSource === 'light', click: () => deps.onSetTheme('light') },
          { label: '深色', type: 'radio', checked: deps.themeSource === 'dark', click: () => deps.onSetTheme('dark') },
        ],
      },
      { type: 'separator' },
      { role: 'resetZoom', label: '实际大小' },
      { role: 'zoomIn', label: '放大' },
      { role: 'zoomOut', label: '缩小' },
      { type: 'separator' },
      { role: 'togglefullscreen', label: '全屏' },
    ],
  });

  template.push({
    label: '后端',
    submenu: [{ label: '重启后端', click: deps.onRestartBackend }],
  });

  template.push({
    label: '帮助',
    submenu: [
      { label: '查看日志…', click: deps.onViewLogs },
      { label: '托盘测试气泡', click: deps.onTestTray },
      { label: '打开日志目录', click: deps.onOpenLogs },
      { type: 'separator' },
      { label: '关于 mewcode', click: () => void import('electron').then(({ dialog }) => dialog.showMessageBox({ title: 'mewcode', message: 'mewcode 桌面壳 0.1.0', detail: '数据面与浏览器版完全一致：本机 HTTP + SSE。' })) },
    ],
  });

  return Menu.buildFromTemplate(template);
}