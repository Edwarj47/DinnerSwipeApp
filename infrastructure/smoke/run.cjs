const assert = require("node:assert/strict"),
  { chromium } = require("playwright"),
  { PNG } = require("pngjs");
const origin = process.env.SMOKE_ORIGIN || "http://127.0.0.1:19233";
const address = new URL(origin);
if (!["127.0.0.1", "localhost"].includes(address.hostname))
  throw Error(
    "Fixture browser smoke tests are restricted to local candidate images",
  );
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
      [320, 800],
    ]) {
      const context = await browser.newContext({
          viewport: { width, height },
          serviceWorkers: "block",
        }),
        page = await context.newPage(),
        errors = [];
      let weeklyFixture = false;
      const weeklyWrites = [];
      let showWelcome = false,
        verifyEmail = false;
      let groupSelected = false, recipeFixture = false, customDifficulties = [];
      const groupWrites = [];
      const groceryWrites = [];
      const team = { id: "meal-team", name: "Meal team", is_personal: false, current_user_role: "owner" };
      const recipe = { id: "qc-soup", name: "QC group soup", servings: 2, difficulty: "easy", meal_type: "dinner", source_type: "manual",
        ingredients: [], instructions: [], tags: [], photo_url: null, total_minutes: null, prep_minutes: null,
        can_edit: true, validation_status: "approved", validation_warnings: [], nutrition: null };
      page.on("pageerror", (error) => errors.push(error.message));
      await context.addInitScript(() => {
        localStorage.setItem("dinnerSwipeWebSession", "1");
        localStorage.setItem("dinnerSwipeOfflineOwner", "smoke-user");
      });
      await context.route("**/*", (route) => {
        const req = route.request(),
          url = new URL(req.url()),
          p = url.pathname;
        if (!p.startsWith("/api/"))
          return url.origin === origin ? route.continue() : route.abort();
        assert.equal(
          url.origin,
          origin,
          "Web API requests must stay on staging/candidate origin",
        );
        const reply = (data) =>
          route.fulfill({
            contentType: "application/json",
            body: JSON.stringify(data),
          });
        if (req.method() !== "GET") {
          if (p === "/api/v1/grocery-lists/current/items") {
            const data = req.postDataJSON();
            assert.deepEqual(data, { display_name: "Paper towels", quantity: 2, unit: "rolls", category: "household" });
            groceryWrites.push(data);
            return reply({ id: "qc-household", ...data });
          }
          if (p === "/api/v1/auth/resend-verification") return reply({ status: "sent", sent: true });
          if (p === "/api/v1/profile" && req.method() === "PUT") {
            const data = req.postDataJSON();
            customDifficulties = data.notification_preferences.recipe_difficulties ?? [];
            return reply({ ...data, email: "smoke@example.com",
              tutorial_completed_at: showWelcome ? null : "2026-11-17",
              tutorial_version_seen: showWelcome ? null : "2026-11-17" });
          }
          if (p === "/api/v1/households/meal-team/switch") {
            groupSelected = true;
            return reply(team);
          }
          if (p === "/api/v1/households/meal-team/weekly-plans/current/slots") {
            groupWrites.push(p);
            assert.equal(req.postDataJSON().recipe_id, recipe.id);
            return reply({});
          }
          if (p.startsWith("/api/v1/weekly-plans/")) {
            weeklyWrites.push(p);
            return route.abort();
          }
          if (p === "/api/v1/profile/onboarding") {
            assert.equal(req.method(), "PATCH");
            showWelcome = false;
            return reply({
              email: "smoke@example.com",
              tutorial_dismissed_at: "2026-11-17",
              tutorial_version_seen: "2026-11-17",
            });
          }
          assert.equal(p, "/api/v1/profile/planning");
          return reply({
            mode: "manual",
            reset_day: 0,
            notify: false,
            time_zone: "UTC",
            time_zone_configured: true,
          });
        }
        if (p.endsWith("/auth/status"))
          return reply({
            user_id: "smoke-user",
            email: "smoke@example.com",
            email_verified: !verifyEmail,
            content_automation_enabled: false,
          });
        if (p === "/api/v1/workouts/status") return reply({ enabled: true });
        if (p === "/api/v1/workouts/planning-reminders") return reply({ personal: {
          mode: "manual", reset_day: 0, notify: false, time_zone: "UTC", time_zone_configured: true,
        }, groups: [] });
        if (p === "/api/v1/profile")
          return reply({
            email: "smoke@example.com",
            household_size: 2,
            allergens: [],
            disliked_ingredients: [],
            notification_preferences: { recipe_difficulties: customDifficulties },
            appearance_preferences: { accent: "black" },
            experience_preferences: { mode: "nutrition", weight_unit: "kg" },
            tutorial_completed_at: showWelcome ? null : "2026-11-17",
            tutorial_version_seen: showWelcome ? null : "2026-11-17",
          });
        if (p.endsWith("/subscription/status"))
          return reply(
            verifyEmail
              ? {
                  basic_active: true,
                  premium_active: false,
                  active: false,
                  current_tier: "basic",
                  plans: [],
                  welcome_eligible: true,
                  welcome_requires_verification: true,
                }
              : {
                  basic_active: true,
                  premium_active: true,
                  active: true,
                  current_tier: "premium",
                  plans: [],
                  welcome_active: true,
                  welcome_ends_at: "2030-01-01T00:00:00Z",
                  welcome_days_remaining: 30,
                },
          );
        const group = {
          id: "personal",
          name: "Personal",
          is_personal: true,
          is_default: true,
          current_user_role: "owner",
        };
        if (p.endsWith("/households/current")) return reply(groupSelected ? team : group);
        if (p.endsWith("/households")) return reply([group, team]);
        if (p === "/api/v1/grocery-lists/current") return reply({ items: [], recipe_groups: [], pantry_coverage_version: 1 });
        if (recipeFixture && p === "/api/v1/recipes" && url.searchParams.get("collection") === "library") return reply([recipe]);
        if (p.endsWith("/weekly-plans/current"))
          return reply({
            id: "smoke-plan",
            week_start: "2026-11-16",
            slots: weeklyFixture ? [{ id: "qc-slot", slot_type: "meal", slot_date: "2026-11-21", recipe_id: "qc-recipe", recipe_name: "QC weekly meal", servings: 2, sort_order: 0 }] : [],
            meal_target: 2,
          });
        return reply([]);
      });
      await page.goto(origin + "/");
      await page
        .getByRole("button", { name: "Swiping for: Personal", exact: true })
        .waitFor();
      const logo = page
        .getByRole("img", { name: "Dinner Swipe logo", exact: true })
        .first();
      await logo.waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      const pixels = PNG.sync.read(await logo.screenshot());
      let dark = 0,
        white = 0,
        total = 0;
      for (
        let y = Math.floor(pixels.height / 4);
        y < (3 * pixels.height) / 4;
        y++
      )
        for (
          let x = Math.floor(pixels.width / 4);
          x < (3 * pixels.width) / 4;
          x++
        ) {
          const i = (y * pixels.width + x) * 4,
            r = pixels.data[i],
            g = pixels.data[i + 1],
            b = pixels.data[i + 2];
          total++;
          if (r < 70 && g < 70 && b < 70) dark++;
          if (r > 220 && g > 220 && b > 220) white++;
        }
      assert(
        dark > total * 0.04 && white > total * 0.15,
        "Brand asset pixels must render",
      );
      await page
        .getByRole("button", { name: "Open settings", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Expand Appearance", exact: true })
        .click();
      await page
        .getByRole("radio", { name: "Black accent", exact: true })
        .waitFor();
      assert.equal(await page.getByRole("radio").count(), 7);
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'button,input,[role="button"],[role="radio"]',
          ),
        ]
          .filter((element) => {
            const r = element.getBoundingClientRect();
            return (
              r.width > 0 &&
              r.height > 0 &&
              (r.left < -1 || r.right > innerWidth + 1)
            );
          })
          .map(
            (element) =>
              element.getAttribute("aria-label") || element.textContent,
          ),
      );
      assert.deepEqual(overflow, []);
      assert.deepEqual(errors, []);
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({
          path: `${process.env.SMOKE_SCREENSHOTS}/${width}-settings.png`,
        });
      await page
        .getByRole("button", { name: "Close settings", exact: true })
        .click();
      await page.getByRole("button", { name: "Swiping for: Personal", exact: true }).click();
      const groupSearch = page.getByRole("textbox", { name: "Search groups", exact: true });
      await groupSearch.fill("Meal team");
      await page.setViewportSize({ width, height: 360 });
      await page.waitForTimeout(350);
      const searchBounds = await groupSearch.boundingBox();
      assert(searchBounds && searchBounds.y >= 0 && searchBounds.y + searchBounds.height <= 360, "Group search must remain visible in a keyboard-sized viewport");
      assert.equal(await groupSearch.inputValue(), "Meal team");
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SMOKE_SCREENSHOTS}/${width}-group-search-short.png` });
      await page.getByRole("radio", { name: "Meal team", exact: true }).click();
      await page.setViewportSize({ width, height });
      await page.getByText("Choose a group", { exact: true }).waitFor({ state: "hidden" });
      recipeFixture = true;
      await page.goto(origin + "/recipes");
      await page.getByRole("button", { name: "Open QC group soup", exact: true }).click();
      await page.getByRole("button", { name: "Plan for group", exact: true }).click();
      await page.getByText("Added to the group week.", { exact: true }).waitFor();
      assert.deepEqual(groupWrites, ["/api/v1/households/meal-team/weekly-plans/current/slots"]);
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SMOKE_SCREENSHOTS}/${width}-group-recipe-plan.png` });
      await page.getByRole("button", { name: "Close recipe details", exact: true }).click();
      groupSelected = false; recipeFixture = false;
      await page.goto(origin + "/recipes");
      await page.getByRole("button", { name: "Open settings", exact: true }).click();
      await page.getByRole("button", { name: "Expand Meals", exact: true }).click();
      await page.getByRole("textbox", { name: "Custom difficulty", exact: true }).fill("Saved level");
      await page.getByRole("button", { name: "Add difficulty", exact: true }).click();
      await page.getByText("Difficulty levels saved.", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Close settings", exact: true }).click();
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await page.getByRole("button", { name: "Manual", exact: true }).click();
      await page.getByRole("button", { name: "Difficulty: Easy", exact: true }).click();
      await page.getByRole("radio", { name: "Saved Level", exact: true }).waitFor();
      await page.getByRole("radio", { name: "Custom", exact: true }).click();
      await page.getByRole("radio", { name: "Custom", exact: true }).waitFor({ state: "hidden" });
      await page.getByRole("textbox", { name: "Custom difficulty", exact: true }).scrollIntoViewIfNeeded();
      assert.equal(await page.getByRole("textbox", { name: "Custom difficulty", exact: true }).inputValue(), "");
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SMOKE_SCREENSHOTS}/${width}-difficulty-custom-empty.png` });
      await page.getByRole("textbox", { name: "Custom difficulty", exact: true }).fill("My own level");
      await page.getByRole("button", { name: "Difficulty: Custom", exact: true }).waitFor();
      await page.getByRole("textbox", { name: "Custom difficulty", exact: true }).scrollIntoViewIfNeeded();
      assert.equal(await page.getByRole("textbox", { name: "Custom difficulty", exact: true }).inputValue(), "My own level");
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SMOKE_SCREENSHOTS}/${width}-difficulty-choice.png` });
      const requiredWarning = page.getByText("Enter a name and use 1-30 servings.", { exact: true });
      const recipeName = page.getByLabel("Recipe name", { exact: true });
      const servings = page.getByLabel("Servings", { exact: true });
      const sodium = page.getByLabel("Sodium (mg)", { exact: true });
      await sodium.fill("180");
      assert.equal(await sodium.inputValue(), "180", "Manual nutrition must expose sodium in milligrams");
      await recipeName.focus();
      await recipeName.press("Tab");
      assert.equal(await requiredWarning.count(), 0, "Pristine and blurred fields must not show submission errors");
      await page.getByRole("button", { name: "Save recipe", exact: true }).scrollIntoViewIfNeeded();
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SMOKE_SCREENSHOTS}/${width}-manual-pristine.png`, fullPage: true });
      await page.getByRole("button", { name: "Save recipe", exact: true }).click();
      await requiredWarning.waitFor({ state: "visible" });
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SMOKE_SCREENSHOTS}/${width}-manual-invalid.png` });
      await recipeName.fill("QC recipe");
      await servings.fill("31");
      await page.getByRole("button", { name: "Save recipe", exact: true }).click();
      await requiredWarning.waitFor({ state: "visible" });
      await servings.fill("4");
      await requiredWarning.waitFor({ state: "hidden" });
      assert.deepEqual(errors, []);
      await page.goto(origin + "/grocery?mode=add");
      for (const label of ["Item name", "Quantity (optional)", "Unit (optional)"])
        await page.getByText(label, { exact: true }).waitFor();
      const householdName = page.getByRole("textbox", { name: "Manual item name", exact: true });
      assert.equal(await householdName.getAttribute("placeholder"), "e.g. Paper towels");
      assert.equal(await page.getByRole("textbox", { name: "Manual item quantity", exact: true }).getAttribute("placeholder"), "e.g. 2");
      assert.equal(await page.getByRole("textbox", { name: "Manual item unit", exact: true }).getAttribute("placeholder"), "e.g. rolls");
      const addHousehold = page.getByRole("button", { name: "Add household item", exact: true });
      assert.equal(await addHousehold.isDisabled(), true);
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SMOKE_SCREENSHOTS}/${width}-grocery-add-empty.png` });
      await householdName.fill(" Paper towels ");
      await page.getByRole("textbox", { name: "Manual item quantity", exact: true }).fill("2");
      await page.getByRole("textbox", { name: "Manual item unit", exact: true }).fill(" rolls ");
      if (width < 500) await page.setViewportSize({ width, height: 480 });
      await addHousehold.scrollIntoViewIfNeeded();
      const addBounds = await addHousehold.boundingBox();
      assert(addBounds && addBounds.y >= 0 && addBounds.y + addBounds.height <= (width < 500 ? 480 : height), "Grocery Add must stay reachable");
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SMOKE_SCREENSHOTS}/${width}-grocery-add-ready.png` });
      await addHousehold.click();
      await page.getByText("Household item added.", { exact: true }).waitFor();
      assert.equal(groceryWrites.length, 1);
      await page.setViewportSize({ width, height });
      weeklyFixture = true;
      await page.goto(origin + "/week");
      await page.getByText("QC weekly meal", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Reset Saturday", exact: true }).click();
      const resetTitle = page.getByText("Reset saturday?", { exact: true });
      await resetTitle.waitFor({ state: "visible" });
      await resetTitle.evaluate(element => {
        window.__weeklyResetTitles = [element.textContent];
        window.__weeklyResetObserver = new MutationObserver(() => window.__weeklyResetTitles.push(element.textContent));
        window.__weeklyResetObserver.observe(element, { childList: true, characterData: true, subtree: true });
      });
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await resetTitle.waitFor({ state: "hidden" });
      const resetTitles = await page.evaluate(() => {
        window.__weeklyResetObserver.disconnect();
        return window.__weeklyResetTitles;
      });
      assert(!resetTitles.includes("Reset ?"), "Closing the reset popup must not clear its day before the fade ends");
      assert.deepEqual(weeklyWrites, [], "Cancel must not send a plan mutation");
      await page.getByText("QC weekly meal", { exact: true }).waitFor();
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SMOKE_SCREENSHOTS}/${width}-weekly-cancel.png` });
      weeklyFixture = false;
      showWelcome = true;
      await page.goto(origin + "/");
      await page
        .getByText("What would you like to do first?", { exact: true })
        .waitFor();
      await page
        .getByRole("button", { name: "Plan meals", exact: true })
        .click();
      await page
        .getByText("Explore Dinner Swipe", { exact: true })
        .waitFor({ state: "hidden" });
      await page.getByTestId("tour-callout").waitFor();
      await page.getByRole("button", { name: "Experience: Nutrition", exact: true }).waitFor();
      assert.equal((await page.getByText("Switch Nutrition and Workouts", { exact: true }).count()) >= 1, true);
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({ path: `${process.env.SMOKE_SCREENSHOTS}/${width}-experience-tour.png` });
      await page.getByRole("button", { name: "Next tour step", exact: true }).click();
      await page.getByTestId("tour-callout").waitFor();
      assert.equal(
        (await page.getByText("Choose a meal", { exact: true }).count()) >= 1,
        true,
      );
      assert.equal(
        await page.getByText("Action saved", { exact: true }).count(),
        0,
      );
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({
          path: `${process.env.SMOKE_SCREENSHOTS}/${width}-tutorial.png`,
        });
      await page.getByRole("button", { name: "Try it", exact: true }).click();
      await page.getByRole("button", { name: "End tour", exact: true }).click();
      await page.getByTestId("tour-toolbar").waitFor({ state: "hidden" });
      verifyEmail = true;
      await page.reload();
      await page.getByRole("button", { name: "Swiping for: Personal", exact: true }).waitFor();
      await page.getByRole("button", { name: "Open settings", exact: true }).click();
      await page.getByRole("button", { name: "Expand Account", exact: true }).click();
      await page.getByRole("button", { name: "Expand Subscription", exact: true }).click();
      await page.getByText("Basic FREE", { exact: true }).waitFor();
      await page
        .getByText("30 days of Premium, on us", { exact: true })
        .waitFor();
      await page
        .getByText("No card. No automatic charge.", { exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole("button", {
            name: "Resend verification email",
            exact: true,
          })
          .count(),
        1,
      );
      assert.equal(
        await page
          .getByRole("button", { name: "Start Basic free trial", exact: true })
          .count(),
        0,
      );
      await page.getByRole("button", { name: "Resend verification email", exact: true }).click();
      await page.getByText("Verification email sent. Check your inbox or spam folder.", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Expand Account details", exact: true }).click();
      await page.getByRole("button", { name: "Resend verification", exact: true }).click();
      const resendMessages = page.getByText("Verification email sent. Check your inbox or spam folder.", { exact: true });
      await resendMessages.nth(1).waitFor();
      await resendMessages.nth(1).scrollIntoViewIfNeeded();
      if (process.env.SMOKE_SCREENSHOTS)
        await page.screenshot({
          path: `${process.env.SMOKE_SCREENSHOTS}/${width}-welcome.png`,
        });
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`Browser smoke ${width}x${height}: passed`);
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
