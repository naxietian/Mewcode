package com.mewcode.llm;

import com.mewcode.config.ProviderConfig;
import com.mewcode.conversation.ConversationManager;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

/**
 * 服务商在长输出/大上下文时可能直接关流（既没有 {@code [DONE]}，也没有 usage chunk）。
 * 这条路径必须自己补一个 {@link StreamEvent.StreamEnd}：
 * 以前什么都不发，消费方在空队列上等满超时，界面把一次正常回答报成 "Stream timeout"。
 */
class OpenAiCompatStreamEndTest {

    /** 起一个只回一段 SSE 就关连接的假服务商，返回监听地址。 */
    private static HttpServer startFakeProvider(String sseBody) throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/chat/completions", exchange -> {
            byte[] body = sseBody.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
            // 不设 Content-Length：靠关连接表示结束，正是要覆盖的场景
            exchange.sendResponseHeaders(200, 0);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
                os.flush();
            }
            exchange.close();
        });
        server.start();
        return server;
    }

    private static OpenAiCompatClient clientFor(HttpServer server) {
        var cfg = new ProviderConfig();
        cfg.setName("fake");
        cfg.setProtocol("openai-compat");
        cfg.setBaseUrl("http://127.0.0.1:" + server.getAddress().getPort());
        cfg.setApiKey("test-key");
        cfg.setModel("test-model");
        return new OpenAiCompatClient(cfg, "system");
    }

    @Test
    void eofWithoutDoneStillEmitsStreamEnd() throws Exception {
        // 一段正常文本增量，然后连接直接断开（没有 [DONE]、没有 usage）
        String sse = """
                data: {"choices":[{"index":0,"delta":{"content":"你好"},"finish_reason":null}]}

                data: {"choices":[{"index":0,"delta":{"content":"世界"},"finish_reason":"stop"}]}

                """;
        var server = startFakeProvider(sse);
        try {
            var queue = clientFor(server).stream(new ConversationManager(), List.of());
            var text = new StringBuilder();
            StreamEvent.StreamEnd end = null;
            long deadline = System.currentTimeMillis() + 10_000;
            while (System.currentTimeMillis() < deadline) {
                StreamEvent event = queue.poll(1, TimeUnit.SECONDS);
                if (event == null) continue;
                if (event instanceof StreamEvent.TextDelta td) text.append(td.text());
                if (event instanceof StreamEvent.StreamEnd se) {
                    end = se;
                    break;
                }
                if (event instanceof StreamEvent.Error err) fail("不该报错：" + err.message());
            }
            assertEquals("你好世界", text.toString());
            assertNotNull(end, "关流后必须补 StreamEnd，否则消费方只能等到超时");
            // finish_reason=stop 在客户端统一映射成 end_turn；关流兜底必须沿用这个映射
            assertEquals("end_turn", end.stopReason(), "沿用已收到的 finish_reason 映射");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void doneWithoutUsageStillEmitsStreamEnd() throws Exception {
        String sse = """
                data: {"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":null}]}

                data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

                data: [DONE]

                """;
        var server = startFakeProvider(sse);
        try {
            var queue = clientFor(server).stream(new ConversationManager(), List.of());
            StreamEvent.StreamEnd end = null;
            long deadline = System.currentTimeMillis() + 10_000;
            while (System.currentTimeMillis() < deadline) {
                StreamEvent event = queue.poll(1, TimeUnit.SECONDS);
                if (event == null) continue;
                if (event instanceof StreamEvent.StreamEnd se) {
                    end = se;
                    break;
                }
            }
            assertNotNull(end);
            assertEquals("end_turn", end.stopReason());
        } finally {
            server.stop(0);
        }
    }
}
