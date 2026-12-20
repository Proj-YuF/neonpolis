export const SHELL_CSS_BLOCKS = [
  `#root:fullscreen,#root:-webkit-full-screen{width:100%;height:100%}
#root:fullscreen>compose-component,#root:-webkit-full-screen>compose-component{width:100%;height:100%}`,
  `#shell{position:fixed;inset:0;width:100dvw;height:100dvh;z-index:1;display:flex;background:var(--md-sys-color-surface);overscroll-behavior:none;overflow:hidden;font-family:"Google Sans Flex",Roboto,system-ui,sans-serif}
#shell .rail{display:none;flex:none;width:96px;flex-direction:column;align-items:center;background:var(--md-sys-color-surface-container);padding-top:env(safe-area-inset-top,0px);padding-bottom:calc(8px + env(safe-area-inset-bottom,0px));padding-left:env(safe-area-inset-left,0px)}
#shell .rail .menu{width:48px;height:48px;margin:4px 0;display:grid;place-items:center;color:var(--md-sys-color-on-surface-variant)}
#shell .rail .items{display:flex;flex-direction:column;gap:12px;margin-top:8px}
#shell .rail .item{display:flex;flex-direction:column;align-items:center;gap:4px}
#shell .rail .ind{width:56px;height:32px;border-radius:16px;display:grid;place-items:center;color:var(--md-sys-color-on-surface-variant)}
#shell .rail .item.sel .ind{background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container)}
#shell .rail .lab{width:36px;height:12px;border-radius:6px;background:var(--md-sys-color-surface-container-highest)}
#shell .main{flex:1;min-width:0;display:flex;flex-direction:column;padding-right:env(safe-area-inset-right,0px)}
#shell .top{height:calc(64px + env(safe-area-inset-top,0px));flex:none;display:flex;align-items:center;background:var(--md-sys-color-surface-container);padding:env(safe-area-inset-top,0px) 4px 0 16px}
#shell .top .title{font-size:22px;line-height:28px;font-weight:500;color:var(--md-sys-color-on-surface)}
#shell .top .acts{margin-left:auto;display:flex}
#shell .top .act{width:48px;height:48px;display:grid;place-items:center;color:var(--md-sys-color-on-surface-variant)}
#shell .scroll{flex:1;min-height:0;overflow:hidden}
#shell .content{width:100%;margin:0 auto;display:flex;flex-direction:column;gap:8px}
#shell .block{background:var(--md-sys-color-surface-container-highest);flex:none;position:relative;overflow:hidden}
#shell .block::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,color-mix(in srgb,var(--md-sys-color-surface) 45%,transparent) 50%,transparent 70%);transform:translateX(-100%);animation:shimmer 1.6s infinite}
@keyframes shimmer{to{transform:translateX(100%)}}
@media(prefers-reduced-motion:reduce){#shell .block::after{animation:none}}
#shell .chips{height:48px;flex:none;display:flex;align-items:center;gap:8px;padding-left:18px;overflow:hidden}
#shell .chips .block{height:32px;border-radius:16px}
#shell .shelf{padding:0 16px 16px;overflow:hidden}
#shell .shelf.carousel{padding-right:0}
#shell .stitle{height:50px;display:flex;align-items:center}
#shell .stitle .block{width:168px;height:22px;border-radius:8px}
#shell .row{display:flex;gap:6px}
#shell .row+.row{margin-top:6px}
#shell .tile{border-radius:12px;aspect-ratio:1}
#shell .spacer30{height:30px}
#shell .citem{display:flex;flex-direction:column;gap:6px;flex:none}
#shell .citem .tile{width:100%}
#shell .citem .l1{width:85%;height:14px;border-radius:7px;margin-top:2px}
#shell .citem .l2{width:55%;height:12px;border-radius:6px}
#shell .nav{height:calc(56px + env(safe-area-inset-bottom,0px));flex:none;background:var(--md-sys-color-surface);display:flex;padding-bottom:env(safe-area-inset-bottom,0px);padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}
#shell .nav .item{flex:1;display:flex;justify-content:center;padding-top:12px}
#shell .nav .ind{width:56px;height:32px;border-radius:16px;display:grid;place-items:center;color:var(--md-sys-color-on-surface-variant)}
#shell .nav .item.sel .ind{background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container)}
#shell svg{width:24px;height:24px;fill:currentColor}`,
  `@media(min-width:600px){
  #shell .rail{display:flex}
  #shell .nav{display:none}
}
@media(min-width:840px){
  #shell .content{max-width:1400px;gap:16px}
  #shell .shelf{padding:0 24px 24px}
  #shell .shelf.carousel{padding-right:0}
  #shell .stitle{height:60px}
  #shell .carousel .row{gap:12px}
}`,
];

export function checkShellCss(css, assert, label) {
  const activeCss = css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "");
  for (const block of SHELL_CSS_BLOCKS)
    assert(activeCss.includes(block), `${label} shell.css is missing or changed a restored shell rule block`);
}

export function checkHtmlComments(html, assert, label) {
  let open = false;
  let valid = true;
  for (const [delimiter] of html.matchAll(/<!--|-->/g)) {
    if (delimiter === "<!--") {
      if (open) valid = false;
      open = true;
    } else {
      if (!open) valid = false;
      open = false;
    }
  }
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i);
  const headText = head?.[1]
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(title|script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(?:[^"'<>]|"[^"]*"|'[^']*')*>/g, "")
    .trim();
  assert(valid && !open && head && !headText,
    `${label} index.html carries stray HTML comment text`);
}
