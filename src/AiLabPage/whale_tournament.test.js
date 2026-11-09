import { runTournamentBatch } from "./simulatorEngine";
import { BOT_TYPES } from "../AI";

describe("Whale 2.0 vs Hero Tournament Benchmark", () => {
  it("runs a 20-match tournament batch between Whale 2.0 (P1) and Hero (P2), verifying dominant win rate >65-75%", async () => {
    const batch = await runTournamentBatch({
      p1Type: BOT_TYPES.WHALE,
      p2Type: BOT_TYPES.HERO,
      matchCount: 20,
      startSeed: 8880
    });

    console.log(`================ JS TOURNAMENT RESULTS (WHALE 2.0 vs HERO) ================`);
    console.log(`Total Matches: ${batch.totalMatches}`);
    console.log(`Whale 2.0 Wins: ${batch.p1Wins} / ${batch.totalMatches} (${batch.p1Winrate}%)`);
    console.log(`Hero Wins: ${batch.p2Wins} / ${batch.totalMatches} (${batch.p2Winrate}%)`);
    console.log(`Draws: ${batch.draws} (${batch.drawRate}%)`);
    console.log(`Average Net Margin: +${batch.avgMargin} cells`);
    console.log(`Average Territory: Whale 2.0 = ${batch.avgP1Cells} cells vs Hero = ${batch.avgP2Cells} cells`);
    console.log(`============================================================================`);

    expect(batch.totalMatches).toBe(20);
    // Verify dominant win rate > 65% (14+ out of 20 = 70%)
    expect(batch.p1Winrate).toBeGreaterThanOrEqual(65.0);
    expect(batch.p1Wins).toBeGreaterThanOrEqual(13);
    expect(batch.avgMargin).toBeGreaterThan(10.0);
  }, 120000);
});
