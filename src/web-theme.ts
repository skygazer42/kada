export const kadaWebTheme = String.raw`
  :root {
    color-scheme: light;
    --ui-font: -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", Inter, "Microsoft YaHei UI", system-ui, sans-serif;
    --ink: #212b39;
    --muted: #546477;
    --line: #dbe3ec;
    --window-line: #cbd8e6;
    --control-line: #cbd7e4;
    --surface: #fbfcfe;
    --panel: #f5f8fc;
    --toolbar: #f8fafd;
    --tint: #e4effb;
    --selected: #d8e3f0;
    --hover: #e8eff7;
    --primary: #263647;
    --primary-hover: #3a4e65;
    --link: #345677;
    --focus: #3c6295;
    --error: #8f332f;
    --warning: #89532b;
    --sidebar: linear-gradient(152deg, #f1f5fa, #e5edf6);
    --backdrop: radial-gradient(ellipse at 80% 100%, #d0e5f4, transparent 65%), linear-gradient(145deg, #edf4fb, #dfeaf6);
    --window-shadow: 0 28px 64px #365d802c, 0 7px 20px #41698a14;
    --dialog-shadow: 0 18px 38px #2c4b6e27, 0 4px 12px #2c4b6e17;
    --window-gutter: clamp(16px, 3.5vw, 52px);
    --content-gutter: clamp(14px, 2.4vw, 25px);
    --window-radius: 19px;
    --panel-radius: 12px;
    --control-radius: 8px;
    background: #edf4fb;
    color: var(--ink);
    font: 14px/1.55 var(--ui-font);
    accent-color: var(--primary);
  }
  *, *::before, *::after { box-sizing: border-box; }
  [hidden] { display: none !important; }
  body { margin: 0; }
  button, input, select, textarea { font: inherit; color: inherit; }
  button, summary { cursor: pointer; }
  button:disabled { opacity: .55; cursor: default; }
  :focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  a { color: var(--link); }
  dialog {
    max-height: calc(100dvh - 28px);
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--surface);
    color: var(--ink);
    box-shadow: var(--dialog-shadow);
  }
  dialog::backdrop { background: #26364738; }
  .kada-desktop { min-height: 100dvh; padding: var(--window-gutter); background: var(--backdrop); }
  .kada-window {
    width: min(100%, var(--window-width, 1460px));
    min-width: 0;
    margin-inline: auto;
    border: 1px solid var(--window-line);
    border-radius: var(--window-radius);
    background: white;
    box-shadow: var(--window-shadow);
  }
  .kada-titlebar {
    padding: 11px var(--content-gutter);
    border-radius: var(--window-radius) var(--window-radius) 0 0;
    border-bottom: 1px solid var(--line);
    background: var(--toolbar);
  }
  .kada-titlebar h1 { margin: 0; font-size: 17px; font-weight: 670; letter-spacing: -.02em; overflow-wrap: anywhere; }
  .kada-titlebar p { margin: 3px 0 0; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
  .kada-content { min-width: 0; padding: var(--content-gutter); }
  .kada-panel, .kada-sheet .kada-content > section {
    min-width: 0;
    border: 1px solid var(--line);
    border-radius: var(--panel-radius);
    padding: clamp(12px, 2.2vw, 19px);
    background: var(--surface);
  }
  .kada-sheet .kada-content > section + section { margin-top: 12px; }
  :where(.kada-controls) button {
    min-height: 34px;
    padding: 5px 10px;
    border: 1px solid var(--control-line);
    border-radius: var(--control-radius);
    background: white;
    color: var(--ink);
  }
  :where(.kada-controls) button:hover:not(:disabled) { background: var(--hover); }
  :where(.kada-controls) button.primary { border-color: var(--primary); background: var(--primary); color: white; font-weight: 650; }
  :where(.kada-controls) button.primary:hover:not(:disabled) { background: var(--primary-hover); }
  :where(.kada-controls) :is(input:not([type=checkbox], [type=radio], [type=file]), select, textarea) {
    min-width: 0;
    min-height: 34px;
    padding: 6px 8px;
    border: 1px solid var(--control-line);
    border-radius: var(--control-radius);
    background: white;
  }
  @media (max-width: 900px) { :root { --window-gutter: 16px; } }
  @media (max-width: 680px) {
    :root { --window-gutter: 0px; }
    .kada-desktop { padding: 0; }
    .kada-window { border: 0; border-radius: 0; box-shadow: none; }
    .kada-titlebar { border-radius: 0; }
    :where(.kada-controls) :is(input:not([type=checkbox], [type=radio]), select, textarea) { font-size: 16px; }
  }
`;
