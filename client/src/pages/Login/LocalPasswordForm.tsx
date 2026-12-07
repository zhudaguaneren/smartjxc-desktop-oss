import React, { useRef, useState } from "react";
import { Button, Form, Input } from "antd";

type LocalPasswordInput = {
  newPassword: string;
  confirmPassword: string;
};

type LocalPasswordResult = {
  status: "confirmed" | "already-ready" | "rejected" | "unknown";
};

export type LocalPasswordActions = {
  mode: "setup" | "reset";
  submit: (input: LocalPasswordInput) => Promise<LocalPasswordResult>;
  returnToLogin: () => void;
};

type FormStatus = "idle" | "pending" | LocalPasswordResult["status"];

const copy = {
  setup: {
    title: "首次设置管理员密码",
    submit: "设置密码",
    success: "管理员密码已设置，请登录。",
  },
  reset: {
    title: "本机重置管理员密码",
    submit: "重置密码",
    success: "管理员密码已重置，请重新登录。",
  },
} as const;

export default function LocalPasswordForm({
  mode,
  submit,
  returnToLogin,
}: LocalPasswordActions): React.ReactElement {
  const [status, setStatus] = useState<FormStatus>("idle");
  const submissionLocked = useRef(false);
  const labels = copy[mode];

  const handleSubmit = async (values: LocalPasswordInput) => {
    if (submissionLocked.current) return;
    submissionLocked.current = true;
    setStatus("pending");

    let next: LocalPasswordResult["status"] = "unknown";
    try {
      const result = await submit({
        newPassword: values.newPassword,
        confirmPassword: values.confirmPassword,
      });
      if (
        result.status === "confirmed" ||
        result.status === "rejected" ||
        (mode === "setup" && result.status === "already-ready")
      ) {
        next = result.status;
      }
    } catch {
      // 宿主未给出确定终态时不转为可重试，也不展示原始异常。
    }

    if (next === "rejected") submissionLocked.current = false;
    setStatus(next);
  };

  return (
    <>
      <header className="form-heading">
        <h2>{labels.title}</h2>
      </header>
      {status === "unknown" ? (
        <p role="alert">
          密码操作结果未确认。请在桌面端核对状态，系统不会自动重试。
        </p>
      ) : status === "confirmed" || status === "already-ready" ? (
        <>
          <p role="status">
            {status === "already-ready"
              ? "管理员已初始化，请使用现有密码登录。"
              : labels.success}
          </p>
          <Button
            className="login-button"
            type="primary"
            onClick={returnToLogin}
            block
          >
            返回登录
          </Button>
        </>
      ) : (
        <Form<LocalPasswordInput>
          name={`local-password-${mode}`}
          onFinish={handleSubmit}
          autoComplete="off"
          size="large"
          layout="vertical"
          requiredMark={false}
          disabled={status === "pending"}
          clearOnDestroy
        >
          <Form.Item
            name="newPassword"
            label="新密码"
            rules={[
              { required: true, message: "请输入新密码" },
              {
                async validator(_, value: unknown) {
                  if (
                    typeof value === "string" &&
                    value !== "" &&
                    ([...value].length < 8 ||
                      new TextEncoder().encode(value).byteLength > 72)
                  ) {
                    throw new Error("新密码至少8个字符且不能超过72个UTF-8字节");
                  }
                },
              },
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Form.Item
            name="confirmPassword"
            label="确认新密码"
            dependencies={["newPassword"]}
            rules={[
              { required: true, message: "请再次输入新密码" },
              ({ getFieldValue }) => ({
                async validator(_, value: unknown) {
                  if (
                    typeof value === "string" &&
                    value !== "" &&
                    value !== getFieldValue("newPassword")
                  ) {
                    throw new Error("两次密码不一致");
                  }
                },
              }),
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Button
            className="login-button"
            type="primary"
            htmlType="submit"
            loading={status === "pending"}
            block
          >
            {labels.submit}
          </Button>
          {status === "rejected" ? (
            <p role="alert">密码操作未完成，请检查后重试。</p>
          ) : null}
        </Form>
      )}
    </>
  );
}
