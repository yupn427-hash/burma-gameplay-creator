import { expect, test } from "@playwright/test";

test("home dashboard renders without signing in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /viral gameplay video/i })).toBeVisible();
  await expect(page.getByText("AI Voice-over Studio").first()).toBeVisible();
});

test("settings and about render without signing in", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: /ဆက်တင်|Settings/ }).first()).toBeVisible();
  await page.goto("/about");
  await expect(page.getByRole("heading").first()).toBeVisible();
});


test("Hero Encyclopedia exposes only the three supported Global games on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/encyclopedia", { waitUntil: "networkidle" });

  await expect(page.getByRole("heading", { name: "Hero စွယ်စုံကျမ်း" })).toBeVisible();
  const gameSelect = page.getByRole("combobox").first();
  await expect(gameSelect.locator("option")).toHaveCount(3);
  await expect(gameSelect.locator("option").nth(0)).toHaveText("Dota 2 — Global");
  await expect(gameSelect.locator("option").nth(1)).toHaveText("Mobile Legends: Bang Bang — Global");
  await expect(gameSelect.locator("option").nth(2)).toHaveText("Honor of Kings — Global");

  await expect(page.getByRole("textbox").first()).toHaveAttribute("placeholder", /Xiao Qiao/);
  await expect(page.getByRole("button", { name: "Arthur" })).toBeVisible();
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
    sessionStorage.setItem("task:hero-encyclopedia-v18", JSON.stringify({ status: "success", data: savedEntry }));
    sessionStorage.setItem("task:hero-encyclopedia-compare-v18", JSON.stringify({ status: "success", data: savedEntry }));
  }, entry);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/encyclopedia?game=Dota%202&hero=Pudge", { waitUntil: "networkidle" });

  await expect(page.getByRole("heading", { name: "Pudge" }).first()).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(/မတူညီသော Hero/);
  const navigation = page.getByRole("navigation", { name: "Hero အပိုင်းများ" });
  await expect(navigation).toBeVisible();
  const skillsLink = navigation.getByRole("link").nth(2);
  await expect(skillsLink).toHaveAttribute("href", "#hero-skills");
  await skillsLink.focus();
  await expect(skillsLink).toBeFocused();
  await skillsLink.click();
  await expect(page).toHaveURL(/#hero-skills$/);
  await expect(page.locator("#hero-skills")).toBeVisible();
});
