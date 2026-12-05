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
