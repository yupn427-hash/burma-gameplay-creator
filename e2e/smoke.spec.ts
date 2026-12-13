import { expect, test } from "@playwright/test";

test("home dashboard renders without signing in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /CREATE WITH AI/i })).toBeVisible();
  await expect(page.getByText("Gaming Creator Studio").first()).toBeVisible();
});

test("protected account route redirects to the auth screen", async ({ page }) => {
  await page.goto("/account");
  await expect(page).toHaveURL(/\/auth$/);
  await expect(page.getByRole("heading", { name: "အကောင့်ဝင်ရန်" })).toBeVisible();
});

test("sign-in form rejects an empty email before calling the network", async ({ page }) => {
  await page.goto("/auth");
  const email = page.getByRole("textbox", { name: "Email" });
  await expect(email).toBeVisible();
  await page.getByRole("button", { name: "ဝင်ရန်" }).click();
  const message = await email.evaluate((el) => (el as HTMLInputElement).validationMessage);
  expect(message.length).toBeGreaterThan(0);
});

test("sign-in shows the app error when credentials are rejected", async ({ page }) => {
  const authCalls: string[] = [];
  await page.route("**/auth/v1/**", (route) => {
    authCalls.push(route.request().url());
    return route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({
        error: "invalid_grant",
        error_description: "Invalid login credentials",
        msg: "Invalid login credentials",
      }),
    });
  });
  await page.goto("/auth", { waitUntil: "networkidle" });
  const email = page.getByRole("textbox", { name: "Email" });
  const password = page.getByRole("textbox", { name: /စကားဝှက် \(အနည်းဆုံး/ });
  await expect(email).toBeEditable();
  await email.fill("e2e@example.com");
  await password.fill("wrong-password");
  await expect(email).toHaveValue("e2e@example.com");
  await page.getByRole("button", { name: "ဝင်ရန်" }).click();
  await expect(page.getByRole("status")).toContainText(/မမှန်ပါ|ချိတ်ဆက်မှု/);
  expect(authCalls.length).toBeGreaterThan(0);
});

test("Content Studio's editing tab responds to a real browser interaction", async ({ page }) => {
  await page.goto("/ideas", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Gaming Creator Studio" })).toBeVisible();

  const contentTab = page.getByRole("button", { name: "Content ဖန်တီးရန်" }).first();
  const editingTab = page.getByRole("button", { name: "Video တည်းဖြတ်ရန်" });

  await expect(contentTab).toHaveAttribute("aria-pressed", "true");
  await editingTab.click();
  await expect(editingTab).toHaveAttribute("aria-pressed", "true");
  await expect(contentTab).toHaveAttribute("aria-pressed", "false");
});

test("Hero Encyclopedia exposes only the three supported Global games on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/encyclopedia", { waitUntil: "networkidle" });

  await expect(page.getByRole("heading", { name: "Hero Encyclopedia" })).toBeVisible();
  const gameSelect = page.getByRole("combobox").first();
  await expect(gameSelect.locator("option")).toHaveCount(3);
  await expect(gameSelect.locator("option").nth(0)).toHaveText("Dota 2 — Global");
  await expect(gameSelect.locator("option").nth(1)).toHaveText("Mobile Legends: Bang Bang — Global");
  await expect(gameSelect.locator("option").nth(2)).toHaveText("Honor of Kings — Global");

  await expect(page.getByRole("textbox").first()).toHaveAttribute("placeholder", /Pudge, Layla, Shangguan/);
  const dimensions = await page.evaluate(() => ({
    viewportWidth: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
});

test("Hero Encyclopedia result has keyboard-accessible mobile section navigation", async ({ page }) => {
  const entry = {
    game: "Dota 2",
    hero: "Pudge",
    heroImageUrl: "",
    overview: "A strength-based initiator and durable frontliner.",
    role: "Initiator / Roamer",
    difficulty: "Medium",
    lore: "A mysterious butcher from the Fields of Endless Carnage.",
    loreDetails: {
      origin: "The Fields of Endless Carnage.",
      earlyLife: "Not established in official lore.",
      keyEvents: [],
      relationships: [],
      motivations: "Driven by hunger.",
      personality: "Relentless.",
      storyArc: "Not established in official lore.",
      currentStatus: "Current status not confirmed.",
      spoilerNote: "Contains light lore spoilers.",
    },
    skills: [{ name: "Meat Hook", type: "Active", effect: "Pulls a target.", usage: "Aim carefully.", imageUrl: "" }],
    combos: ["Hook then follow up."],
    build: [],
    buildItems: [{ name: "Blink Dagger", imageUrl: "", reason: "Initiation", phase: "core", priority: 1, alternatives: [] }],
    counters: [],
    threats: [],
    matchupDetails: [],
    strengths: ["Strong pickoff potential"],
    weaknesses: ["Hook accuracy is important"],
    patchNote: "Current patch not verified.",
    patchHistory: [],
    sources: [{ title: "Official Dota 2 hero directory", url: "https://www.dota2.com/heroes" }],
  };

  await page.addInitScript((savedEntry) => {
    sessionStorage.setItem("task:hero-encyclopedia-v16", JSON.stringify({ status: "success", data: savedEntry }));
    sessionStorage.setItem("task:hero-encyclopedia-compare-v16", JSON.stringify({ status: "success", data: savedEntry }));
  }, entry);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/encyclopedia?game=Dota%202&hero=Pudge", { waitUntil: "networkidle" });

  await expect(page.getByRole("heading", { name: "Pudge" }).first()).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(/မတူညီသော Hero/);
  const navigation = page.getByRole("navigation", { name: "Hero sections" });
  await expect(navigation).toBeVisible();
  const skillsLink = navigation.getByRole("link").nth(2);
  await expect(skillsLink).toHaveAttribute("href", "#hero-skills");
  await skillsLink.focus();
  await expect(skillsLink).toBeFocused();
  await skillsLink.click();
  await expect(page).toHaveURL(/#hero-skills$/);
  await expect(page.locator("#hero-skills")).toBeVisible();
});
