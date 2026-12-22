import { systemCheck } from "./setup.js";
import { $, node, dialog, action, modal, content } from "./ui.js";
import { json, request } from "./io.js";
let account;
async function refreshAccount() {
  try {
    account = await json("/account");
  } catch (e) {
    account = { error: e.message };
  }
  $("account").classList.toggle("online", !!account.loggedIn);
  $("account").textContent = account.loggedIn ? "ChatGPT" : "Account";
}
async function showAccount() {
  dialog("Account");
  content.append(node("p", "Checking connection…"));
  await refreshAccount();
  if (!modal.open || $("heading").textContent !== "Account") return;
  content.replaceChildren();
  if (account.error) {
    content.append(node("p", account.error));
    action("System check", "settings-2", systemCheck);
    action("Refresh", "repeat-2", showAccount);
    return;
  }
  if (account.loggedIn) {
    content.append(
      node("strong", "ChatGPT · " + (account.plan || "Codex").toUpperCase()),
      node("span", "Model " + account.model),
    );
    for (const w of [account.primary, account.secondary].filter(Boolean)) {
      const left = Math.max(0, 100 - w.used);
      const period =
        w.minutes === 10080
          ? "Weekly"
          : w.minutes
            ? w.minutes / 60 + " h"
            : "Limit for Codex";
      const progress = node("progress");
      progress.max = 100;
      progress.value = left;
      progress.setAttribute("aria-label", period);
      content.append(
        node("p", period + " · remaining " + left + "%"),
        progress,
      );
      if (w.reset)
        content.append(
          node(
            "small",
            "Resets " + new Date(w.reset * 1000).toLocaleString("en"),
          ),
        );
    }
    content.append(
      node(
        "p",
        "Analysis uses your allowance in Codex. Sign-in is shared with Codex CLI. Videos and tabs are stored locally. During analysis Codex can access frames and audio.",
      ),
    );
    action("System check", "settings-2", systemCheck);
    action("Refresh", "repeat-2", showAccount);
  } else {
    content.append(
      node(
        "p",
        "Sign in to ChatGPT in your browser. Analysis requires access to gpt-6.3-astra in Codex. Your plan limits apply.",
      ),
    );
    const signin = action("Sign in with ChatGPT", "arrow-right", async () => {
      signin.disabled = true;
      signin.textContent = "Complete sign-in in your browser…";
      try {
        const r = await request("/login", { method: "POST" });
        if (!r.ok) throw Error("Sign-in failed. Try again.");
        await refreshAccount();
        if (modal.open && $("heading").textContent === "Account") showAccount();
      } catch (e) {
        signin.disabled = false;
        signin.textContent = "Try again";
        content.append(node("p", e.message));
      }
    });
  }
}
$("account").onclick = showAccount;

export { account, refreshAccount, showAccount };
