/** The Growth Signals menu. Functional, not polished. */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Growth Signals")
    .addItem("Refresh source data", "refreshSource")
    .addItem("Recalculate scores", "recalculateScores")
    .addItem("Run simulation (Draft vs Active)", "runSimulation")
    .addItem("Generate AI briefs", "generateBriefs")
    .addItem("Run QA", "runQa")
    .addItem("Open Review Queue", "openReviewQueue")
    .addSeparator()
    .addItem("Publish rules (Draft → Active)", "publishRules")
    .addItem("Publish approved release", "publishRelease")
    .addSeparator()
    .addSubMenu(SpreadsheetApp.getUi().createMenu("Admin")
      .addItem("Set up sheet", "setupSheet")
      .addItem("Install daily refresh trigger", "installDailyTrigger")
      .addItem("Check live batch on Atlas", "checkLiveBatch")
      .addItem("Add accuracy sample (100 titles)", "addAccuracySample")
      .addItem("Measure classification accuracy", "measureAccuracy"))
    .addToUi();
}
