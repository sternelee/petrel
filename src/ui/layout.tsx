import { PrefsModal, Sidebar, Topbar } from "./components";

export function AdminDocument({
  cssText,
  clientJs,
}: {
  cssText: string;
  clientJs: string;
}) {
  return (
    <html lang="zh-CN">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <title>petrel · 云端网关</title>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem('petrel_theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';document.documentElement.dataset.themeOpt=t;}catch(e){}`,
          }}
        />
        <style dangerouslySetInnerHTML={{ __html: cssText }} />
      </head>
      <body class="m-0 min-h-screen bg-bg text-fg antialiased">
        <Sidebar />
        <div class="min-h-screen pl-[212px] transition-all max-md:pl-[64px]">
          <Topbar />
          <main id="view" class="mx-auto max-w-[1060px] px-7 py-6 max-md:px-4">
            <div class="mp-card flex items-center justify-center gap-3 py-20 text-muted">
              <span class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-line border-t-[var(--accent)]" />
              正在加载工作台…
            </div>
          </main>
        </div>
        <div id="editor-modal-root" />
        <div id="modal-root" />
        <div
          id="toast-root"
          class="fixed right-5 bottom-5 z-[80] flex flex-col items-end gap-2"
        />
        <PrefsModal />
        <script dangerouslySetInnerHTML={{ __html: clientJs }} />
      </body>
    </html>
  );
}
