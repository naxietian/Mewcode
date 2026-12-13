package com.mewcode.terminal;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * 可注入的 PTY 进程句柄。
 *
 * <p>生产实现包 pty4j（ConPTY / Unix pty）；测试用假实现，因此会话与注册表逻辑
 * 不需要真实终端也能验证（C1）。
 */
public interface PtyProcessHandle {

    /** 写入子进程 stdin（用户按键字节）。 */
    OutputStream out();

    /** 读取子进程 stdout/stderr 合并流（终端语义下就是屏幕输出）。 */
    InputStream in();

    /** 终端尺寸变化（C2：面板尺寸同步）。 */
    void resize(int cols, int rows);

    /** 强制结束子进程（C3：关闭应用时回收）。 */
    void destroy();

    boolean isAlive();
}
