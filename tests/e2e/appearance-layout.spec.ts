import { expect, test } from '@playwright/test';

test('custom sound colors keep source, swatch, and reset on one row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await page.getByRole('button', { name: '配色' }).click();
  const dialog = page.getByRole('dialog', { name: '配色', exact: true });
  await dialog.getByLabel('音の配色').selectOption('custom');

  const targetNames = ['鍵盤', 'トネッツ', '背景', 'ノート', '共通発光'];
  for (const targetName of targetNames) {
    const card = dialog.getByRole('group', { name: targetName, exact: true });
    await card.getByLabel(`${targetName}の色源`).selectOption('solid');
    const swatch = card.getByRole('button', {
      name: `${targetName}の単色 の色を選ぶ`,
    });
    await expect(swatch).toBeVisible();
    await card.getByRole('button', { name: 'テーマの既定色に戻す' }).click();
  }

  for (const width of [320, 480, 768, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    for (const targetName of targetNames) {
      const card = dialog.getByRole('group', {
        name: targetName,
        exact: true,
      });
      const geometry = await card.evaluate((element) => {
        const source = element.querySelector('.appearance-target-main-row');
        const select = source?.querySelector('select');
        const color = element.querySelector('.appearance-target-color');
        const editor = element.querySelector('.appearance-color-editor');
        const name = element.querySelector('.appearance-color-name');
        const parentDialog = element.closest('dialog');
        if (!source || !select || !color || !editor || !name || !parentDialog)
          throw new Error('色源、色見本、色名がありません。');
        const sourceBounds = source.getBoundingClientRect();
        const selectBounds = select.getBoundingClientRect();
        const colorBounds = color.getBoundingClientRect();
        return {
          selectRight: selectBounds.right,
          colorLeft: colorBounds.left,
          colorRight: colorBounds.right,
          selectTop: selectBounds.top,
          colorTop: colorBounds.top,
          sourceBottom: sourceBounds.bottom,
          colorBottom: colorBounds.bottom,
          editorColumns: getComputedStyle(editor).gridTemplateColumns,
          nameDisplay: getComputedStyle(name).display,
          dialogWidth: parentDialog.scrollWidth,
          dialogClientWidth: parentDialog.clientWidth,
        };
      });
      expect(geometry.colorLeft).toBeGreaterThanOrEqual(
        geometry.selectRight - 1,
      );
      expect(geometry.colorTop).toBeGreaterThanOrEqual(geometry.selectTop - 1);
      expect(geometry.colorTop).toBeLessThanOrEqual(geometry.selectTop + 1);
      expect(geometry.colorBottom).toBeLessThanOrEqual(
        geometry.sourceBottom + 1,
      );
      expect(geometry.editorColumns.split(' ')).toHaveLength(1);
      expect(geometry.nameDisplay).toBe('none');
      expect(geometry.dialogWidth).toBeLessThanOrEqual(
        geometry.dialogClientWidth,
      );
    }
  }
});

test('sound color adjustment toggle and disclosure share a row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await page.getByRole('button', { name: '配色' }).click();
  const dialog = page.getByRole('dialog', { name: '配色', exact: true });
  await dialog.getByLabel('音の配色').selectOption('custom');
  const targetNames = ['鍵盤', 'トネッツ', '背景', 'ノート', '共通発光'];

  for (const targetName of targetNames) {
    const card = dialog.getByRole('group', { name: targetName, exact: true });
    for (const [index, adjustment] of [
      { checkboxName: `${targetName}の色を調整`, summaryName: '色を調整' },
      {
        checkboxName: `${targetName}のスケール外の色を調整`,
        summaryName: 'スケール外の色を調整',
      },
    ].entries()) {
      const pair = card.locator('.appearance-adjustment-pair').nth(index);
      const checkbox = pair.getByRole('checkbox', {
        name: adjustment.checkboxName,
      });
      const details = pair.locator('details');
      const summary = details.locator('summary');
      await expect(summary).toHaveText(adjustment.summaryName);
      await expect(pair.locator('> .appearance-checkbox-field')).toHaveText('');
      await expect(details).not.toHaveAttribute('open', '');
      const before = await summary.boundingBox();
      const wasChecked = await checkbox.isChecked();
      expect(before).not.toBeNull();
      const cardTopBefore = await card.evaluate(
        (element) => element.getBoundingClientRect().top,
      );
      const summaryOffsetBefore = before!.y - cardTopBefore;
      const summaryCenter = before!.y + before!.height / 2;
      const checkboxBounds = await checkbox.boundingBox();
      expect(checkboxBounds).not.toBeNull();
      const checkboxCenter = checkboxBounds!.y + checkboxBounds!.height / 2;
      expect(Math.abs(summaryCenter - checkboxCenter)).toBeLessThanOrEqual(1);

      await checkbox.click();
      await expect(details).not.toHaveAttribute('open', '');
      await expect(checkbox).toHaveJSProperty('checked', !wasChecked);
      await summary.click();
      await expect(details).toHaveAttribute('open', '');
      const contentBounds = await details
        .locator('.appearance-adjustment-content')
        .boundingBox();
      const rangeBounds = await details
        .locator('.appearance-range-control')
        .evaluateAll((elements) =>
          elements.map((element) => {
            const bounds = element.getBoundingClientRect();
            return { left: bounds.left, right: bounds.right };
          }),
        );
      const dialogBounds = await dialog.boundingBox();
      const dialogDimensions = await dialog.evaluate((element) => ({
        width: element.clientWidth,
        scrollWidth: element.scrollWidth,
      }));
      expect(contentBounds).not.toBeNull();
      expect(dialogBounds).not.toBeNull();
      const expandedSummaryBounds = await summary.boundingBox();
      const cardTopAfter = await card.evaluate(
        (element) => element.getBoundingClientRect().top,
      );
      const expandedCheckboxBounds = await checkbox.boundingBox();
      expect(expandedSummaryBounds).not.toBeNull();
      expect(
        Math.abs(expandedSummaryBounds!.y - cardTopAfter - summaryOffsetBefore),
      ).toBeLessThanOrEqual(1);
      expect(expandedCheckboxBounds).not.toBeNull();
      expect(
        Math.abs(
          expandedSummaryBounds!.y +
            expandedSummaryBounds!.height / 2 -
            (expandedCheckboxBounds!.y + expandedCheckboxBounds!.height / 2),
        ),
      ).toBeLessThanOrEqual(1);
      expect(contentBounds!.x + contentBounds!.width).toBeLessThanOrEqual(
        dialogBounds!.x + dialogBounds!.width + 1,
      );
      for (const bounds of rangeBounds) {
        expect(bounds.left).toBeGreaterThanOrEqual(dialogBounds!.x - 1);
        expect(bounds.right).toBeLessThanOrEqual(
          dialogBounds!.x + dialogBounds!.width + 1,
        );
      }
      expect(dialogDimensions.scrollWidth).toBeLessThanOrEqual(
        dialogDimensions.width,
      );
      await summary.click();
      await expect(details).not.toHaveAttribute('open', '');
    }
  }
});
