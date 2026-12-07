// 来源：公众号@小林coding
// 后端八股网站：xiaolincoding.com
// Agent网站：xiaolinnote.com
// 简历模版：jianli.xiaolinnote.com

package com.mewcode.permission;

/**
 * 用户对一次授权请求的答复。feedback 是拒绝时顺带输入的话，
 * 会拼进拒绝结果交给模型，让模型按用户的要求换个做法。
 */
public record PermissionReply(PermissionResponse response, String feedback) {

    public PermissionReply {
        if (feedback == null) feedback = "";
    }

    public static PermissionReply of(PermissionResponse response) {
        return new PermissionReply(response, "");
    }
}
