import type {
  MetabookDataset,
  Thesis,
  ThesisDetail,
} from '@metabook/centaur-client'
import { clamp, mean, round } from './math.js'
import type {
  BayesianAnalysisResult,
  DebateRealityAudit,
  FalsifiabilityGrade,
  ThesisAuditResult,
  ThesisBackerAudit,
  ThesisRealityAudit,
} from './types.js'

function determineFalsifiabilityGrade(
  thesis: Thesis,
  detail: ThesisDetail | undefined,
): {
  grade: FalsifiabilityGrade
  wrongIfLevel: number | null
  targetLevel: number | null
  expiresAt: string | null
} {
  let wrongIfLevel: number | null = null
  let targetLevel: number | null = null
  let expiresAt: string | null = null

  if (detail?.backers) {
    for (const backer of detail.backers.items) {
      for (const reason of backer.reasons) {
        if (
          wrongIfLevel === null &&
          reason.wrongIfLevel !== null &&
          Number.isFinite(reason.wrongIfLevel)
        ) {
          wrongIfLevel = reason.wrongIfLevel
        }
        if (
          targetLevel === null &&
          reason.targetLevel !== null &&
          Number.isFinite(reason.targetLevel)
        ) {
          targetLevel = reason.targetLevel
        }
        if (expiresAt === null && reason.expiresAt !== null) {
          expiresAt = reason.expiresAt
        }
      }
    }
  }

  if (wrongIfLevel !== null) {
    return {
      grade: 'priced_kill',
      wrongIfLevel,
      targetLevel,
      expiresAt,
    }
  }
  if (expiresAt !== null) {
    return {
      grade: 'time_bounded',
      wrongIfLevel: null,
      targetLevel,
      expiresAt,
    }
  }

  // Fallback check on thesis wrongIf string for numeric price kill only if detail missing
  if (!detail && thesis.wrongIf && /\$[0-9,.]+/.test(thesis.wrongIf)) {
    return {
      grade: 'priced_kill',
      wrongIfLevel: null,
      targetLevel: null,
      expiresAt: null,
    }
  }

  return {
    grade: 'qualitative_only',
    wrongIfLevel: null,
    targetLevel,
    expiresAt: null,
  }
}

function bestGrade(grades: readonly FalsifiabilityGrade[]): FalsifiabilityGrade {
  if (grades.includes('priced_kill')) return 'priced_kill'
  if (grades.includes('time_bounded')) return 'time_bounded'
  return 'qualitative_only'
}

/**
 * Directly resolves Centaur SKILL.md's Reach-vs-Skill warning across live Centaur Theses
 * and opposing Bull/Bear Debates (debate.crux, debate.counterpartIds).
 * Re-weights every thesis and debate by backers' Bayesian Shrunk 30D Sharpe x Integrity x
 * Skin-in-the-Game (holding !== null) vs native follower-reach importance, and ranks
 * debates by sharpest Reach-vs-Skill divergence.
 */
export function auditThesesReality(
  dataset: MetabookDataset,
  bayesian: BayesianAnalysisResult,
): ThesisAuditResult {
  const assetById = new Map(dataset.assets.map((a) => [a.id, a]))

  // Index open positions by (traderId, assetId) for skin-in-the-game cross-check
  const openPosByTraderAsset = new Map<string, 'long' | 'short'>()
  for (const pos of dataset.openPositions) {
    openPosByTraderAsset.set(`${pos.traderId}:${pos.assetId}`, pos.direction)
  }

  const thesisAudits: ThesisRealityAudit[] = []
  const thesisAuditById = new Map<number, ThesisRealityAudit>()

  for (const thesis of dataset.theses) {
    const asset = assetById.get(thesis.assetId)
    const detail = dataset.thesisDetails[thesis.id]
    const falsifiability = determineFalsifiabilityGrade(thesis, detail)

    const backerAudits: ThesisBackerAudit[] = []
    let sumReachWeight = 0
    let sumSkillWeight = 0
    let skinCount = 0
    const backerSharpes: number[] = []
    const backerIntegrities: number[] = []

    const rawBackers = detail?.backers?.items ?? []

    if (rawBackers.length > 0) {
      for (const backer of rawBackers) {
        const bProfile = bayesian.byTraderId[backer.traderId]
        const shrunkSharpe = bProfile?.shrunkSharpe ?? 0
        const rawSharpe = bProfile?.rawSharpe30d ?? null
        const shrunkWinRatePct = bProfile?.shrunkWinRatePct ?? 50
        const integrity = bProfile?.integrityMultiplier ?? 0.75

        const inferredHoldingDir = openPosByTraderAsset.get(
          `${backer.traderId}:${thesis.assetId}`,
        )
        const hasSkinInTheGame =
          backer.holding !== null ||
          (inferredHoldingDir !== undefined &&
            (thesis.side === 'both' || inferredHoldingDir === thesis.side))
        const holdingDirection =
          backer.holding?.direction ??
          (hasSkinInTheGame ? (inferredHoldingDir ?? null) : null)

        const reachWeight = Math.max(0, backer.weight)
        // Bayesian skill weight: strictly penalizes negative-Sharpe mega-KOLs,
        // rewards high shrunk Sharpe + high integrity + real open-position skin-in-the-game!
        const skillCore = Math.max(0, shrunkSharpe + 0.35)
        const skinMultiplier = hasSkinInTheGame ? 1.65 : 0.4
        const decayFactor = clamp(backer.decay, 0.1, 1.0)
        const skillWeight = Math.max(
          0.04,
          skillCore * integrity * skinMultiplier * decayFactor,
        )

        if (backer.counts) {
          sumReachWeight += reachWeight
          sumSkillWeight += skillWeight
          if (hasSkinInTheGame) skinCount++
          backerSharpes.push(shrunkSharpe)
          backerIntegrities.push(integrity)
        }

        backerAudits.push({
          traderId: backer.traderId,
          traderName: backer.traderName,
          counts: backer.counts,
          muted: backer.muted,
          hasSkinInTheGame,
          holdingDirection,
          reachWeight: round(reachWeight, 3),
          skillWeight: round(skillWeight, 3),
          shrunkSharpe: round(shrunkSharpe, 4),
          rawSharpe,
          shrunkWinRatePct,
          integrityMultiplier: round(integrity, 4),
          rawRank: bProfile?.rawRank ?? null,
          calibratedRank: bProfile?.calibratedRank ?? null,
        })
      }
    } else if (thesis.latestSupport.length > 0) {
      // Fallback when thesis detail wasn't hydrated: inspect latestSupport traders
      const seen = new Set<number>()
      for (const sup of thesis.latestSupport) {
        if (seen.has(sup.traderId)) continue
        seen.add(sup.traderId)
        const bProfile = bayesian.byTraderId[sup.traderId]
        const shrunkSharpe = bProfile?.shrunkSharpe ?? 0
        const integrity = bProfile?.integrityMultiplier ?? 0.75
        const holdingDir =
          openPosByTraderAsset.get(`${sup.traderId}:${thesis.assetId}`) ?? null
        const hasSkin =
          holdingDir !== null &&
          (thesis.side === 'both' || holdingDir === thesis.side)
        const skillWeight = Math.max(
          0.04,
          Math.max(0, shrunkSharpe + 0.35) * integrity * (hasSkin ? 1.65 : 0.4),
        )
        const reachWeight = thesis.importance / Math.max(1, thesis.backerCount)
        sumReachWeight += reachWeight
        sumSkillWeight += skillWeight
        if (hasSkin) skinCount++
        backerSharpes.push(shrunkSharpe)
        backerIntegrities.push(integrity)

        backerAudits.push({
          traderId: sup.traderId,
          traderName: bProfile?.name ?? `Trader #${sup.traderId}`,
          counts: true,
          muted: false,
          hasSkinInTheGame: hasSkin,
          holdingDirection: holdingDir,
          reachWeight: round(reachWeight, 3),
          skillWeight: round(skillWeight, 3),
          shrunkSharpe: round(shrunkSharpe, 4),
          rawSharpe: bProfile?.rawSharpe30d ?? null,
          shrunkWinRatePct: bProfile?.shrunkWinRatePct ?? 50,
          integrityMultiplier: round(integrity, 4),
          rawRank: bProfile?.rawRank ?? null,
          calibratedRank: bProfile?.calibratedRank ?? null,
        })
      }
    }

    const countedBackers = backerAudits.filter((b) => b.counts).length
    const reachImportance =
      thesis.importance > 0 ? thesis.importance : sumReachWeight
    const skillImportance = sumSkillWeight
    const skinInTheGamePct =
      countedBackers > 0 ? (skinCount / countedBackers) * 100 : 0

    const audit: ThesisRealityAudit = {
      thesisId: thesis.id,
      assetId: thesis.assetId,
      assetSymbol: asset?.symbol ?? `ASSET-${thesis.assetId}`,
      assetName: asset?.name ?? `Asset #${thesis.assetId}`,
      assetClass: asset?.resolvedAssetClass ?? 'other',
      side: thesis.side,
      title: thesis.title,
      statement: thesis.statement,
      category: thesis.category,
      horizon: thesis.horizon,
      status: thesis.status,
      mustBeTrue: thesis.mustBeTrue,
      wrongIf: thesis.wrongIf,
      wrongIfLevel: falsifiability.wrongIfLevel,
      targetLevel: falsifiability.targetLevel,
      expiresAt: falsifiability.expiresAt,
      falsifiabilityGrade: falsifiability.grade,
      reachImportance: round(reachImportance, 3),
      skillImportance: round(skillImportance, 3),
      reachToSkillRatio:
        skillImportance > 0.01
          ? round(reachImportance / skillImportance, 2)
          : 0,
      backerCount: Math.max(thesis.backerCount, countedBackers),
      skinInTheGameCount: skinCount,
      skinInTheGamePct: round(skinInTheGamePct, 1),
      avgBackerShrunkSharpe:
        backerSharpes.length > 0 ? round(mean(backerSharpes), 3) : null,
      avgBackerIntegrity:
        backerIntegrities.length > 0 ? round(mean(backerIntegrities), 3) : null,
      debateId: thesis.debate?.id ?? null,
      debateCrux: thesis.debate?.crux ?? null,
      counterpartIds: thesis.debate?.counterpartIds ?? [],
      contextNoteText: detail?.contextNote?.text ?? null,
      contextNoteCheckedAt: detail?.contextNote?.checkedAt ?? null,
      citations: detail?.contextNote?.citations ?? [],
      backers: backerAudits.sort((a, b) => b.skillWeight - a.skillWeight),
    }

    thesisAudits.push(audit)
    thesisAuditById.set(audit.thesisId, audit)
  }

  // Group opposing Bull/Bear debates by debate.id (or counterpart links)
  const debateGroups = new Map<number, ThesisRealityAudit[]>()
  for (const audit of thesisAudits) {
    if (audit.debateId === null) continue
    const list = debateGroups.get(audit.debateId)
    if (list) list.push(audit)
    else debateGroups.set(audit.debateId, [audit])
  }

  // Ensure counterpartIds are included if they missed debateId linkage
  for (const audit of thesisAudits) {
    if (audit.debateId === null) continue
    const list = debateGroups.get(audit.debateId)!
    for (const cpId of audit.counterpartIds) {
      const cp = thesisAuditById.get(cpId)
      if (cp && !list.some((x) => x.thesisId === cp.thesisId)) {
        list.push(cp)
      }
    }
  }

  const debates: DebateRealityAudit[] = []

  for (const [debateId, members] of debateGroups.entries()) {
    const bullTheses = members.filter((m) => m.side === 'long')
    const bearTheses = members.filter((m) => m.side === 'short')
    if (bullTheses.length === 0 && bearTheses.length === 0) continue

    const primary = members[0]!
    const bullReach = bullTheses.reduce((acc, t) => acc + t.reachImportance, 0)
    const bearReach = bearTheses.reduce((acc, t) => acc + t.reachImportance, 0)
    const totalReach = bullReach + bearReach

    const bullSkill = bullTheses.reduce((acc, t) => acc + t.skillImportance, 0)
    const bearSkill = bearTheses.reduce((acc, t) => acc + t.skillImportance, 0)
    const totalSkill = bullSkill + bearSkill

    const reachBullShare =
      totalReach > 1e-9 ? clamp((bullReach / totalReach) * 100, 0, 100) : 50
    const skillBullShare =
      totalSkill > 1e-9 ? clamp((bullSkill / totalSkill) * 100, 0, 100) : 50
    const divergencePp = Math.abs(skillBullShare - reachBullShare)

    const sideWinner = (bullSharePct: number): 'bull' | 'bear' | 'tied' => {
      if (bullSharePct >= 52.5) return 'bull'
      if (bullSharePct <= 47.5) return 'bear'
      return 'tied'
    }

    const reachWinner = sideWinner(reachBullShare)
    const skillWinner = sideWinner(skillBullShare)
    const verdictFlipped =
      reachWinner !== skillWinner &&
      reachWinner !== 'tied' &&
      skillWinner !== 'tied'

    const bullSkinTotal = bullTheses.reduce(
      (acc, t) => acc + t.skinInTheGameCount,
      0,
    )
    const bullBackerTotal = bullTheses.reduce(
      (acc, t) => acc + Math.max(t.backers.filter((b) => b.counts).length, 0),
      0,
    )
    const bearSkinTotal = bearTheses.reduce(
      (acc, t) => acc + t.skinInTheGameCount,
      0,
    )
    const bearBackerTotal = bearTheses.reduce(
      (acc, t) => acc + Math.max(t.backers.filter((b) => b.counts).length, 0),
      0,
    )

    const bullSkinInTheGamePct =
      bullBackerTotal > 0 ? (bullSkinTotal / bullBackerTotal) * 100 : 0
    const bearSkinInTheGamePct =
      bearBackerTotal > 0 ? (bearSkinTotal / bearBackerTotal) * 100 : 0

    const bullSharpes = bullTheses
      .map((t) => t.avgBackerShrunkSharpe)
      .filter((v): v is number => v !== null)
    const bearSharpes = bearTheses
      .map((t) => t.avgBackerShrunkSharpe)
      .filter((v): v is number => v !== null)

    const reachSidePct =
      reachWinner === 'bear' ? 100 - reachBullShare : reachBullShare
    const skillSidePct =
      skillWinner === 'bear' ? 100 - skillBullShare : skillBullShare

    const headlineInsight = verdictFlipped
      ? `VERDICT FLIP on ${primary.assetSymbol}: ${Math.round(reachSidePct)}% of Follower Reach is ${reachWinner === 'bull' ? 'Bullish' : 'Bearish'}, while ${Math.round(skillSidePct)}% of Bayesian Skill + Skin-in-the-Game is ${skillWinner === 'bull' ? 'Bullish' : 'Bearish'} (${divergencePp.toFixed(1)}pp divergence).`
      : `${primary.assetSymbol} debate (${divergencePp.toFixed(1)}pp Reach-vs-Skill spread): Reach ${Math.round(reachBullShare)}% Bull vs Bayesian Skill ${Math.round(skillBullShare)}% Bull.`

    debates.push({
      debateId,
      assetId: primary.assetId,
      assetSymbol: primary.assetSymbol,
      assetName: primary.assetName,
      assetClass: primary.assetClass,
      crux: primary.debateCrux ?? primary.title,
      bullTheses,
      bearTheses,
      reachBullShare: round(reachBullShare, 1),
      skillBullShare: round(skillBullShare, 1),
      divergencePp: round(divergencePp, 1),
      reachWinner,
      skillWinner,
      verdictFlipped,
      bullSkinInTheGamePct: round(bullSkinInTheGamePct, 1),
      bearSkinInTheGamePct: round(bearSkinInTheGamePct, 1),
      bullAvgShrunkSharpe:
        bullSharpes.length > 0 ? round(mean(bullSharpes), 3) : null,
      bearAvgShrunkSharpe:
        bearSharpes.length > 0 ? round(mean(bearSharpes), 3) : null,
      falsifiabilityGrade: bestGrade(members.map((m) => m.falsifiabilityGrade)),
      headlineInsight,
    })
  }

  // Rank debates by sharpest Reach-vs-Skill divergence descending
  debates.sort((a, b) => {
    if (b.divergencePp !== a.divergencePp) return b.divergencePp - a.divergencePp
    return Number(b.verdictFlipped) - Number(a.verdictFlipped)
  })

  // Sort individual theses by skillImportance descending
  thesisAudits.sort((a, b) => b.skillImportance - a.skillImportance)

  const pricedKillCount = thesisAudits.filter(
    (t) => t.falsifiabilityGrade === 'priced_kill',
  ).length
  const timeBoundedCount = thesisAudits.filter(
    (t) => t.falsifiabilityGrade === 'time_bounded',
  ).length
  const qualitativeOnlyCount = thesisAudits.filter(
    (t) => t.falsifiabilityGrade === 'qualitative_only',
  ).length
  const avgSkinInTheGamePct =
    thesisAudits.length > 0
      ? round(mean(thesisAudits.map((t) => t.skinInTheGamePct)), 1)
      : 0
  const topDebate = debates[0] ?? null

  return {
    theses: thesisAudits,
    debates,
    summary: {
      totalTheses: thesisAudits.length,
      totalDebates: debates.length,
      flippedDebatesCount: debates.filter((d) => d.verdictFlipped).length,
      pricedKillCount,
      timeBoundedCount,
      qualitativeOnlyCount,
      avgSkinInTheGamePct,
      topDivergenceDebate: topDebate
        ? {
            debateId: topDebate.debateId,
            assetSymbol: topDebate.assetSymbol,
            crux: topDebate.crux,
            divergencePp: topDebate.divergencePp,
            verdictFlipped: topDebate.verdictFlipped,
          }
        : null,
    },
  }
}
