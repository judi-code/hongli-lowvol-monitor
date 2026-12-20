(() => {
  'use strict';

  const installBtn = document.getElementById('installBtn');
  const modal = document.getElementById('installModal');
  const installBody = document.getElementById('installBody');
  const closeBtn = document.getElementById('installClose');

  function isStandalone() {
    return window.navigator.standalone === true
      || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }

  // Service worker 仅用于缓存页面外壳以支持离线打开；实时行情始终直接走网络。
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // file:// 或非安全上下文不支持 SW，页面仍可正常使用
      });
    });
  }

  if (!installBtn || !modal || !installBody || !closeBtn) return;

  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  let deferredPrompt = null;
  let lastFocused = null;

  function refreshInstallEntry() {
    installBtn.hidden = isStandalone();
  }

  function installHelpMarkup() {
    if (isIOS) {
      return [
        '<p class="install-lead">几步把监测页面装到桌面，像 App 一样全屏打开。</p>',
        '<ol class="install-steps">',
        '<li><b>使用 Safari 打开本页面</b><span>如果是在微信等应用里，请先点右上角菜单，选择“在浏览器中打开”。</span></li>',
        '<li><b>轻点 Safari 底部的分享按钮</b><span>就是“方框里向上箭头”的图标；iPad 在右上角。</span></li>',
        '<li><b>选择“添加到主屏幕”，再点“添加”</b><span>完成。以后从桌面的「红利低波监测」图标进入即可。</span></li>',
        '</ol>',
        '<p class="install-note">提醒功能需要保持页面打开；系统通知要在主屏幕应用内另外开启。若桌面已有旧图标，建议删除后重新添加以更新图标与版本。</p>',
      ].join('');
    }
    if (isAndroid) {
      return [
        '<p class="install-lead">把监测页面装到桌面，像 App 一样打开。</p>',
        '<ol class="install-steps">',
        '<li><b>使用 Chrome 或 Edge 打开</b><span>在微信等内置浏览器里，请先从菜单选择“在浏览器中打开”。</span></li>',
        '<li><b>点右上角菜单</b><span>选择“安装应用”或“添加到主屏幕”，然后确认。</span></li>',
        '</ol>',
        '<p class="install-note">如果浏览器弹出安装提示，也可以直接点“安装”。提醒功能需要保持页面打开。</p>',
      ].join('');
    }
    return [
      '<p class="install-lead">把红利低波监测固定到桌面，获得独立窗口和更快的启动入口。</p>',
      '<ol class="install-steps">',
      '<li><b>找浏览器地址栏右侧的安装图标</b><span>Chrome / Edge 通常在地址栏右侧，或点右上角菜单。</span></li>',
      '<li><b>选择“安装红利低波监测”</b><span>也可以选择“应用 → 将此站点作为应用安装”或“添加到主屏幕”。</span></li>',
      '<li><b>从桌面或开始菜单打开</b><span>数据仍在本地，提醒功能需要保持页面打开。</span></li>',
      '</ol>',
    ].join('');
  }

  function openInstallHelp() {
    installBody.innerHTML = installHelpMarkup();
    lastFocused = document.activeElement;
    modal.hidden = false;
    document.body.classList.add('modal-open');
    closeBtn.focus();
  }

  function closeInstallHelp() {
    if (modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove('modal-open');
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    refreshInstallEntry();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    refreshInstallEntry();
  });

  if (window.matchMedia) {
    const media = window.matchMedia('(display-mode: standalone)');
    if (media.addEventListener) media.addEventListener('change', refreshInstallEntry);
    else if (media.addListener) media.addListener(refreshInstallEntry);
  }

  installBtn.addEventListener('click', async () => {
    if (deferredPrompt) {
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      try {
        await promptEvent.prompt();
        await promptEvent.userChoice;
      } catch (_) {
        // 浏览器未接受安装提示时，下次点击改为显示文字步骤
      }
      refreshInstallEntry();
      return;
    }
    openInstallHelp();
  });

  closeBtn.addEventListener('click', closeInstallHelp);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeInstallHelp();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !modal.hidden) closeInstallHelp();
  });

  refreshInstallEntry();
})();
