package com.mewcode.tool;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;

class ToolOutputTest {

    @AfterEach
    void cleanup() {
        ToolOutput.clear();
    }

    @Test
    void emitDeliversToInstalledSinkWithDefaultStream() {
        List<String> got = new ArrayList<>();
        ToolOutput.install((text, stream) -> got.add(stream + ":" + text));

        ToolOutput.emit("第一段", "stdout");
        ToolOutput.emit("第二段", null);

        assertEquals(List.of("stdout:第一段", "stdout:第二段"), got);
    }

    @Test
    void clearStopsDelivery() {
        List<String> got = new ArrayList<>();
        ToolOutput.install((text, stream) -> got.add(text));
        ToolOutput.emit("before", "stdout");
        ToolOutput.clear();
        ToolOutput.emit("after", "stdout");

        assertEquals(List.of("before"), got);
    }

    @Test
    void emitWithoutSinkIsNoOp() {
        ToolOutput.clear();
        assertDoesNotThrow(() -> ToolOutput.emit("lost", "stdout"));
    }

    @Test
    void nullOrEmptyTextIsIgnored() {
        List<String> got = new ArrayList<>();
        ToolOutput.install((text, stream) -> got.add(text));
        ToolOutput.emit(null, "stdout");
        ToolOutput.emit("", "stdout");
        assertEquals(List.of(), got);
    }

    @Test
    void sinkExceptionDoesNotBreakToolExecution() {
        ToolOutput.install((text, stream) -> {
            throw new IllegalStateException("client gone");
        });
        assertDoesNotThrow(() -> ToolOutput.emit("chunk", "stdout"));
    }
}