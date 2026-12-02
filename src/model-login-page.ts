import { kadaWebTheme } from "./web-theme.js";

export function modelLoginPage(nonce: string) {
  return String.raw`<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>模型账号登录 · Kada</title>
    <style>
      ${kadaWebTheme}
      main { max-width: 650px; margin: auto; padding: 20px; }
      label, input, select { display: block; margin: 10px 0; }
      input:not([type=checkbox]), select { width: 100%; box-sizing: border-box; }
      #events { white-space: pre-wrap; overflow-wrap: anywhere; }
      .actions { display: flex; gap: 8px; flex-wrap: wrap; }
      a { overflow-wrap: anywhere; }
      .error { color: var(--error); }
    </style>
  </head>
  <body class="kada-controls">
    <main>
      <h1>模型账号登录</h1>
      <p>登录由原电脑的 Pi 完成，影响这台电脑上使用此 provider 的助手。密钥与验证码不进入聊天。</p>
      <button id="begin" type="button">接回原登录链接</button>
      <section id="panel" hidden>
        <label>Provider<select id="provider"></select></label>
        <label>登录方式<select id="way"></select></label>
        <label><input id="replace" type="checkbox"> 允许替换这台电脑的原 Pi 模型凭据</label>
        <div class="actions">
          <button id="start" type="button">开始本次登录</button>
          <button id="cancel" type="button">取消当前登录</button>
          <button id="done" type="button">结束此链接</button>
        </div>
        <div id="events"></div>
        <form id="question" hidden>
          <p id="prompt"></p>
          <input id="answer" autocomplete="off" autocapitalize="none" spellcheck="false">
          <select id="choices" hidden></select>
          <button type="submit">提交原问题</button>
        </form>
      </section>
      <p id="status" role="status" aria-live="polite"></p>
    </main>
    <script nonce="${nonce}">
      const el = id => document.getElementById(id);
      let ticket = location.hash.slice(1);
      let state;
      let questionId;
      let stopped = false;
      let busy = false;
      history.replaceState(null, "", location.pathname);

      async function api(action, input) {
        const response = await fetch("/remote/model-login/" + action, {
          method: input === undefined ? "GET" : "POST",
          credentials: "same-origin",
          redirect: "error",
          headers: input === undefined ? {} : { "Content-Type": "application/json" },
          ...(input === undefined ? {} : { body: JSON.stringify(input) }),
        });
        const value = await response.json();
        if (!response.ok) throw new Error(value.error || "原登录未完成。");
        return value;
      }

      function show(text, error = false) {
        el("status").textContent = text;
        el("status").classList.toggle("error", error);
      }

      function link(url, label, parent) {
        try {
          const target = new URL(url);
          if (
            target.protocol !== "https:" &&
            !(target.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(target.hostname))
          ) {
            return;
          }
          const anchor = document.createElement("a");
          anchor.href = target.href;
          anchor.target = "_blank";
          anchor.rel = "noopener noreferrer";
          anchor.textContent = label || target.href;
          parent.append(anchor, document.createElement("br"));
        } catch {
          // Ignore login links that cannot be parsed as a URL.
        }
      }

      function ways() {
        const provider = state?.providers.find(row => row.id === el("provider").value);
        el("way").replaceChildren();
        for (const [id, label] of [["oauth", "账号 / 订阅"], ["api_key", "API key"]]) {
          if (!provider?.[id === "oauth" ? "oauth" : "apiKey"]) continue;
          const option = document.createElement("option");
          option.value = id;
          option.textContent = label;
          el("way").append(option);
        }
      }

      function render(value) {
        state = value;
        el("begin").hidden = true;
        el("panel").hidden = false;
        const prior = el("provider").value;
        el("provider").replaceChildren();
        for (const provider of value.providers) {
          const option = document.createElement("option");
          option.value = provider.id;
          option.textContent = provider.name + (provider.replaces ? " · 会替换原凭据" : "");
          el("provider").append(option);
        }
        if (value.providers.some(row => row.id === prior)) el("provider").value = prior;

        const selectedWay = el("way").value;
        ways();
        if ([...el("way").options].some(row => row.value === selectedWay)) el("way").value = selectedWay;

        el("start").disabled = !!value.running || busy;
        el("provider").disabled = !!value.running;
        el("way").disabled = !!value.running;
        el("events").replaceChildren();
        for (const event of value.events) {
          const paragraph = document.createElement("p");
          paragraph.textContent = event.type === "device_code"
            ? "设备码：" + event.userCode
            : event.message || event.instructions || "";
          el("events").append(paragraph);
          if (event.type === "auth_url") link(event.url, "打开原 Provider 授权页", el("events"));
          if (event.type === "device_code") link(event.verificationUri, "打开设备码页面", el("events"));
          if (event.type === "info") {
            for (const item of event.links || []) link(item.url, item.label, el("events"));
          }
        }

        if (value.question?.id !== questionId) {
          questionId = value.question?.id;
          el("answer").value = "";
          el("choices").replaceChildren();
        }
        el("question").hidden = !value.question;
        if (value.question) {
          el("prompt").textContent = value.question.message;
          const select = value.question.type === "select";
          el("answer").hidden = select;
          el("choices").hidden = !select;
          el("answer").type = value.question.type === "secret" ? "password" : "text";
          el("answer").placeholder = value.question.placeholder || "";
          if (select && !el("choices").options.length) {
            for (const item of value.question.options) {
              const option = document.createElement("option");
              option.value = item.id;
              option.textContent = item.label;
              el("choices").append(option);
            }
          }
        }

        if (value.result) show(value.result.message, !value.result.ok);
        else if (value.running) show("原 Pi 正在登录。链接到期或关闭后不自动重启登录。");
      }

      async function poll() {
        while (!stopped) {
          try {
            render(await api("state"));
          } catch (error) {
            show(error.message, true);
            if (!ticket) stopped = true;
          }
          if (!stopped) await new Promise(resolve => setTimeout(resolve, 1200));
        }
      }

      async function perform(work) {
        if (busy) return;
        busy = true;
        try {
          await work();
        } catch (error) {
          show(error.message, true);
        } finally {
          busy = false;
        }
      }

      el("begin").onclick = () => void perform(async () => {
        if (ticket) {
          const separator = ticket.indexOf(":");
          if (separator < 0) throw new Error("原登录链接不可读。");
          await api("session", { id: ticket.slice(0, separator), ticket: ticket.slice(separator + 1) });
          ticket = "";
        }
        stopped = false;
        void poll();
      });
      el("provider").onchange = ways;
      el("start").onclick = () => void perform(async () => {
        if (!el("replace").checked) throw new Error("请先确认本机 Pi 凭据替换范围。");
        await api("start", { provider: el("provider").value, way: el("way").value, replace: true });
        el("replace").checked = false;
        render(await api("state"));
      });
      el("cancel").onclick = () => void perform(async () => {
        await api("cancel", {});
        el("answer").value = "";
      });
      el("done").onclick = () => void perform(async () => {
        await api("done", {});
        stopped = true;
        el("answer").value = "";
        el("events").replaceChildren();
        el("panel").hidden = true;
        show("原登录链接已结束。");
      });
      el("question").onsubmit = event => {
        event.preventDefault();
        void perform(async () => {
          const id = questionId;
          const value = state.question.type === "select" ? el("choices").value : el("answer").value;
          el("answer").value = "";
          await api("answer", { id, value });
        });
      };
      addEventListener("pagehide", () => {
        el("answer").value = "";
        stopped = true;
      });
    </script>
  </body>
</html>`;
}
