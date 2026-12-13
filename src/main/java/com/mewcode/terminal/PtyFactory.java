package com.mewcode.terminal;

import java.io.IOException;

/** PTY 工厂：测试注入假实现，生产用 {@link Pty4jFactory}。 */
@FunctionalInterface
public interface PtyFactory {

    PtyProcessHandle spawn(String shell, String cwd, int cols, int rows) throws IOException;
}
