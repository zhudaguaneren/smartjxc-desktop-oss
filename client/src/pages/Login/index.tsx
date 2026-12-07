import { getDesktopBridge } from '../../services/desktop';
import React, { useState, useEffect } from "react";
import { Form, Input, Button, message } from "antd";
import {
  LockOutlined,
  RightOutlined,
} from "@ant-design/icons";
import { useLocation, useNavigate } from "react-router-dom";
import { useUserStore } from "../../stores/userStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useUserPreferenceStore } from "../../stores/userPreferenceStore";
import { login } from "../../services/auth";
import LoginHero from "./LoginHero";
import LocalPasswordForm, { type LocalPasswordActions } from "./LocalPasswordForm";
import "./Login.css";
import "./LoginDesign.css";
import { resolveLoginEntryState, resolvePostLoginPath } from "./loginBehavior";

import { useReducedMotion } from "framer-motion";

type AuthErrorShape = {
  message?: string;
  response?: {
    data?: {
      message?: string;
    };
  };
};

const getAuthErrorMessage = (error: unknown, fallbackMessage: string) => {
  if (typeof error === "object" && error !== null) {
    const typedError = error as AuthErrorShape;
    if (typedError.response?.data?.message) {
      return typedError.response.data.message;
    }
    if (typedError.message) {
      return typedError.message;
    }
  }

  return fallbackMessage;
};

const loginHintLines = [
  "管理员账号：admin。",
  "请使用你设置的管理员密码登录。",
];

const Login: React.FC<{ localPassword?: LocalPasswordActions }> = ({ localPassword }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login: storeLogin } = useUserStore();
  const { systemName, fetchSettings } = useSettingsStore();
  const fetchPreferences = useUserPreferenceStore(
    (state) => state.fetchPreferences,
  );
  const bridge = getDesktopBridge();
  const [desktopMode, setDesktopMode] = useState<'setup' | 'reset'>();
  const [desktopError, setDesktopError] = useState(false);
  useEffect(() => {
    if (!bridge || localPassword) return;
    let active = true;
    bridge.setupState().then((state) => {
      if (active && state === 'setup-required') setDesktopMode('setup');
    }).catch(() => { if (active) setDesktopError(true); });
    return () => { active = false; };
  }, [bridge, localPassword]);
  const passwordActions: LocalPasswordActions | undefined = localPassword ?? (
    bridge && desktopMode ? {
      mode: desktopMode,
      submit: (input) => desktopMode === 'setup' ? bridge.setup(input) : bridge.resetPassword(input),
      returnToLogin: () => setDesktopMode(undefined),
    } : undefined
  );
  const [loading, setLoading] = useState(false);
  const [showFooter, setShowFooter] = useState(false);
  const [form] = Form.useForm();
  const [paused, setPaused] = useState(false);
  const [formFocus, setFormFocus] = useState(false);
  const reduced = !!useReducedMotion();

  // 初始化时获取设置
  useEffect(() => {
    fetchSettings();

    const loginEntryState = resolveLoginEntryState(window.location.search);
    if (loginEntryState.showFooter) {
      setShowFooter(true);
      window.history.replaceState({}, "", loginEntryState.sanitizedPath);
    }
  }, [fetchSettings]);

  const handleLogin = async (values: { password: string }) => {
    setLoading(true);
    try {
      const res = await login({ password: values.password });

      if (res.success && res.data) {
        storeLogin(res.data.token, res.data.user);
        await fetchPreferences();
        const fromPath = (location.state as { from?: { pathname?: string } })
          ?.from?.pathname;
        const defaultHomePage =
          useUserPreferenceStore.getState().resolvedPreferences.layout
            ?.defaultHomePage;
        message.success("登录成功");
        navigate(resolvePostLoginPath(fromPath || defaultHomePage), {
          replace: true,
        });
      } else {
        message.error(res.message || "登录失败");
      }
    } catch (error: unknown) {
      message.error(getAuthErrorMessage(error, "登录失败，请重试"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main
      className={`staff-login login-page ${paused || reduced ? "motion-paused" : ""} ${formFocus ? "is-focused" : ""}`}
    >
      <LoginHero
        systemName={systemName || ""}
        paused={paused}
        reduced={reduced}
        onToggleMotion={() => setPaused((current) => !current)}
      />
      <section className="form-panel" aria-label={passwordActions ? "本机密码操作" : "账号登录"}>
        <div className="form-content enter">
          {passwordActions ? (
            <LocalPasswordForm key={passwordActions.mode} {...passwordActions} />
          ) : (
            <>
              <header className="form-heading">
                <h2>登录工作台</h2>
                {desktopError && <p role="alert">本机状态读取失败，请重新启动桌面应用。</p>}
                {bridge && <button type="button" onClick={() => setDesktopMode('reset')}>本机重置管理员密码</button>}
                <p>使用本机管理员密码继续。</p>
              </header>
              <Form
                form={form}
                name="login"
                onFinish={handleLogin}
                autoComplete="off"
                size="large"
                layout="vertical"
                requiredMark={false}
                disabled={loading}
                onFocus={() => setFormFocus(true)}
                onBlur={(event) => {
                  if (
                    !event.currentTarget.contains(
                      event.relatedTarget as Node | null,
                    )
                  )
                    setFormFocus(false);
                }}
              >
                <Form.Item
                  name="password"
                  label="密码"
                  rules={[{ required: true, message: "请输入密码" }]}
                >
                  <Input.Password
                    prefix={<LockOutlined />}
                    placeholder="请输入密码"
                    autoComplete="current-password"
                  />
                </Form.Item>
                <Button
                  className="login-button"
                  type="primary"
                  htmlType="submit"
                  loading={loading}
                  block
                >
                  {loading ? "正在验证账号" : "登录"}{" "}
                  <RightOutlined className="button-arrow" />
                </Button>
                <p className="help-copy">账号或密码有问题？请联系系统管理员。</p>
              </Form>
              <p className="help-copy">
                <a href="/system-agreement.html">查看 SmartJXC 开源许可证（GPL-3.0-only）</a>
              </p>
              {showFooter && (
                <aside className="login-hints" aria-label="登录说明">
                  <strong>登录说明</strong>
                  {loginHintLines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </aside>
              )}
            </>
          )}
        </div>
      </section>
    </main>
  );
};

export default Login;
