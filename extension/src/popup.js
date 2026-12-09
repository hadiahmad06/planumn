/** Toolbar popup: check and request host access (Firefox asks per site). Written by Ishaan's Claude. */
/* global PLANUMN_INJECT */
(async () => {
  const ext = globalThis.browser ?? globalThis.chrome;
  const origins = ext.runtime.getManifest().host_permissions;
  const status = document.getElementById("status");
  const grant = document.getElementById("grant");

  const render = async () => {
    const has = await ext.permissions.contains({ origins });
    status.textContent = has ? "Access granted. Go to planu.mn and choose Import from APAS." : "Access needed for APAS and planu.mn.";
    document.getElementById("statusbox").className = has ? "status" : "status need";
    grant.hidden = has;
  };

  // permissions.request must run directly from a user action, so it's called in the click handler.
  grant.addEventListener("click", () => {
    ext.permissions.request({ origins }).then(render, render);
  });
  await render();

  // L21 (Hadi's Claude): the opt-in for the APAS overlay. Off until ticked; needs a plan sent from planu.mn.
  const I = PLANUMN_INJECT;
  const box = document.getElementById("inject");
  const plan = document.getElementById("plan");
  const forget = document.getElementById("forget");
  const renderInject = async () => {
    box.checked = (await ext.storage.local.get(I.KEYS.ENABLED))[I.KEYS.ENABLED] === true;
    const sent = (await ext.storage.session.get(I.KEYS.PLAN))[I.KEYS.PLAN];
    plan.textContent = sent
      ? `${sent.courses.length} courses from your plan are held until the browser closes.`
      : "No plan sent yet. On a plan in planu.mn, choose Send plan to APAS overlay.";
    forget.hidden = !sent;
  };
  box.addEventListener("change", async () => {
    await ext.storage.local.set({ [I.KEYS.ENABLED]: box.checked, [I.KEYS.REVISION]: Date.now() });
    await renderInject();
  });
  forget.addEventListener("click", async () => {
    await ext.storage.session.remove(I.KEYS.PLAN);
    await ext.storage.local.set({ [I.KEYS.REVISION]: Date.now() });
    await renderInject();
  });
  await renderInject();
})();
