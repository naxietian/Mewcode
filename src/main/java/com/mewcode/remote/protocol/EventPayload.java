package com.mewcode.remote.protocol;

/** 一个待下发事件的语义部分（不含 seq/时间戳/sessionId）。 */
public record EventPayload(String type, Object data) {
}