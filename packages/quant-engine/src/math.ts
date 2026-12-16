// Pure deterministic statistical & linear algebra primitives for @metabook/quant-engine.
// Zero external dependencies; every operation enforces finite numerical stability.

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  if (value < min) return min
  if (value > max) return max
  return value
}

export function round(value: number, decimals = 4): number {
  if (!Number.isFinite(value)) return 0
  const factor = 10 ** decimals
  const out = Math.round(value * factor) / factor
  return Object.is(out, -0) ? 0 : out
}

export function safeDiv(numerator: number, denominator: number, fallback = 0): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || Math.abs(denominator) < 1e-12) {
    return fallback
  }
  const result = numerator / denominator
  return Number.isFinite(result) ? result : fallback
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!
  }
  return sum / values.length
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid]!
  return (sorted[mid - 1]! + sorted[mid]!) / 2
}

export function sampleVariance(values: readonly number[]): number {
  if (values.length < 2) return 0
  const mu = mean(values)
  let sumSq = 0
  for (let i = 0; i < values.length; i++) {
    const diff = values[i]! - mu
    sumSq += diff * diff
  }
  return sumSq / (values.length - 1)
}

export function sampleStdDev(values: readonly number[]): number {
  return Math.sqrt(Math.max(0, sampleVariance(values)))
}

export function sampleCovariance(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length)
  if (n < 2) return 0
  let sumA = 0
  let sumB = 0
  for (let i = 0; i < n; i++) {
    sumA += a[i]!
    sumB += b[i]!
  }
  const meanA = sumA / n
  const meanB = sumB / n
  let cov = 0
  for (let i = 0; i < n; i++) {
    cov += (a[i]! - meanA) * (b[i]! - meanB)
  }
  return cov / (n - 1)
}

export function dotProduct(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length)
  let sum = 0
  for (let i = 0; i < n; i++) {
    sum += a[i]! * b[i]!
  }
  return sum
}

export function l2Norm(v: readonly number[]): number {
  return Math.sqrt(Math.max(0, dotProduct(v, v)))
}

// ---------------------------------------------------------------------------
// Matrix Algebra
// ---------------------------------------------------------------------------

export function matIdentity(n: number): number[][] {
  const M: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0))
  for (let i = 0; i < n; i++) {
    M[i]![i] = 1
  }
  return M
}

export function matZeros(rows: number, cols: number): number[][] {
  return Array.from({ length: rows }, () => new Array<number>(cols).fill(0))
}

export function matTranspose(A: readonly (readonly number[])[]): number[][] {
  const rows = A.length
  if (rows === 0) return []
  const cols = A[0]!.length
  const T = matZeros(cols, rows)
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      T[j]![i] = A[i]![j]!
    }
  }
  return T
}

export function matMul(
  A: readonly (readonly number[])[],
  B: readonly (readonly number[])[],
): number[][] {
  const m = A.length
  if (m === 0) return []
  const k = A[0]!.length
  const n = B[0]?.length ?? 0
  const C = matZeros(m, n)
  for (let i = 0; i < m; i++) {
    const rowA = A[i]!
    const rowC = C[i]!
    for (let p = 0; p < k; p++) {
      const aip = rowA[p]!
      if (aip === 0) continue
      const rowB = B[p]!
      for (let j = 0; j < n; j++) {
        rowC[j] = rowC[j]! + aip * rowB[j]!
      }
    }
  }
  return C
}

export function matVecMul(A: readonly (readonly number[])[], v: readonly number[]): number[] {
  const m = A.length
  const out = new Array<number>(m).fill(0)
  for (let i = 0; i < m; i++) {
    const row = A[i]!
    let sum = 0
    for (let j = 0; j < row.length; j++) {
      sum += row[j]! * (v[j] ?? 0)
    }
    out[i] = sum
  }
  return out
}

export function matAdd(
  A: readonly (readonly number[])[],
  B: readonly (readonly number[])[],
): number[][] {
  const m = A.length
  if (m === 0) return []
  const n = A[0]!.length
  const C = matZeros(m, n)
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      C[i]![j] = A[i]![j]! + B[i]![j]!
    }
  }
  return C
}

export function matScale(A: readonly (readonly number[])[], scalar: number): number[][] {
  return A.map((row) => row.map((v) => v * scalar))
}

export function quadraticForm(
  v: readonly number[],
  M: readonly (readonly number[])[],
): number {
  const Mv = matVecMul(M, v)
  return dotProduct(v, Mv)
}

/**
 * Gauss-Jordan matrix inversion with partial pivoting.
 * Applies minimal adaptive diagonal ridge jitter ONLY if the matrix is nearly singular,
 * guaranteeing finite, numerically stable output (zero NaN/Infinity).
 */
export function matInverse(A: readonly (readonly number[])[]): {
  inverse: number[][]
  regularized: boolean
} {
  const n = A.length
  if (n === 0) return { inverse: [], regularized: false }

  const attempt = (ridge: number): number[][] | null => {
    const aug: number[][] = Array.from({ length: n }, (_, i) => {
      const row = new Array<number>(2 * n).fill(0)
      for (let j = 0; j < n; j++) {
        row[j] = A[i]![j]! + (i === j ? ridge : 0)
      }
      row[n + i] = 1
      return row
    })

    for (let col = 0; col < n; col++) {
      // Partial pivoting
      let pivotRow = col
      let maxAbs = Math.abs(aug[col]![col]!)
      for (let r = col + 1; r < n; r++) {
        const val = Math.abs(aug[r]![col]!)
        if (val > maxAbs) {
          maxAbs = val
          pivotRow = r
        }
      }
      if (maxAbs < 1e-12 || !Number.isFinite(maxAbs)) {
        return null
      }
      if (pivotRow !== col) {
        const tmp = aug[col]!
        aug[col] = aug[pivotRow]!
        aug[pivotRow] = tmp
      }

      const pivotVal = aug[col]![col]!
      const pRow = aug[col]!
      for (let j = col; j < 2 * n; j++) {
        pRow[j] = pRow[j]! / pivotVal
      }

      for (let r = 0; r < n; r++) {
        if (r === col) continue
        const factor = aug[r]![col]!
        if (factor === 0) continue
        const targetRow = aug[r]!
        for (let j = col; j < 2 * n; j++) {
          targetRow[j] = targetRow[j]! - factor * pRow[j]!
        }
      }
    }

    const inv = matZeros(n, n)
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const val = aug[i]![n + j]!
        if (!Number.isFinite(val)) return null
        inv[i]![j] = val
      }
    }
    return inv
  }

  const exact = attempt(0)
  if (exact) return { inverse: exact, regularized: false }

  const ridges = [1e-8, 1e-6, 1e-4, 1e-2]
  for (const r of ridges) {
    const reg = attempt(r)
    if (reg) return { inverse: reg, regularized: true }
  }

  return { inverse: matIdentity(n), regularized: true }
}

/**
 * Exact Jacobi cyclic eigendecomposition for real symmetric matrices.
 * Returns eigenvalues sorted in descending order and corresponding orthonormal eigenvectors (columns).
 */
export function jacobiEigenSymmetric(
  S: readonly (readonly number[])[],
  maxSweeps = 100,
  tolerance = 1e-12,
): { eigenvalues: number[]; eigenvectors: number[][] } {
  const n = S.length
  if (n === 0) return { eigenvalues: [], eigenvectors: [] }
  if (n === 1) {
    return { eigenvalues: [S[0]![0]!], eigenvectors: [[1]] }
  }

  // Symmetrize copy
  const A: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => 0.5 * (S[i]![j]! + S[j]![i]!)),
  )
  const V = matIdentity(n)

  const maxIterations = Math.max(50, maxSweeps * n * n)
  for (let iter = 0; iter < maxIterations; iter++) {
    // Find largest off-diagonal element
    let p = 0
    let q = 1
    let maxOffDiag = 0
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const absVal = Math.abs(A[i]![j]!)
        if (absVal > maxOffDiag) {
          maxOffDiag = absVal
          p = i
          q = j
        }
      }
    }

    if (maxOffDiag < tolerance) break

    const app = A[p]![p]!
    const aqq = A[q]![q]!
    const apq = A[p]![q]!

    // Compute Jacobi rotation angle (c, s) numerically stably
    const tau = (aqq - app) / (2 * apq)
    const t =
      tau >= 0
        ? 1 / (tau + Math.sqrt(1 + tau * tau))
        : -1 / (-tau + Math.sqrt(1 + tau * tau))
    const c = 1 / Math.sqrt(1 + t * t)
    const s = t * c

    // Update diagonal entries
    A[p]![p] = app - t * apq
    A[q]![q] = aqq + t * apq
    A[p]![q] = 0
    A[q]![p] = 0

    // Update off-diagonal rows/cols
    for (let k = 0; k < n; k++) {
      if (k === p || k === q) continue
      const akp = A[k]![p]!
      const akq = A[k]![q]!
      const newAkp = c * akp - s * akq
      const newAkq = s * akp + c * akq
      A[k]![p] = newAkp
      A[p]![k] = newAkp
      A[k]![q] = newAkq
      A[q]![k] = newAkq
    }

    // Accumulate eigenvectors
    for (let k = 0; k < n; k++) {
      const vkp = V[k]![p]!
      const vkq = V[k]![q]!
      V[k]![p] = c * vkp - s * vkq
      V[k]![q] = s * vkp + c * vkq
    }
  }

  // Sort descending by eigenvalue
  const pairs = Array.from({ length: n }, (_, i) => ({
    val: A[i]![i]!,
    idx: i,
  })).sort((a, b) => b.val - a.val)

  const eigenvalues = pairs.map((entry) => entry.val)
  const eigenvectors = matZeros(n, n)
  for (let col = 0; col < n; col++) {
    const srcCol = pairs[col]!.idx
    for (let row = 0; row < n; row++) {
      eigenvectors[row]![col] = V[row]![srcCol]!
    }
  }

  return { eigenvalues, eigenvectors }
}

/**
 * Exact Effective Independent Bets (N_eff) via Jacobi eigendecomposition participation ratio:
 *   N_eff = (sum_m lambda_m)^2 / sum_m (lambda_m^2)
 * Strictly satisfies 1 <= N_eff <= K for any K x K PSD correlation matrix with unit diagonal.
 */
export function computeEffectiveIndependentBets(
  corrMatrix: readonly (readonly number[])[],
): { nEff: number; eigenvalues: number[] } {
  const k = corrMatrix.length
  if (k === 0) return { nEff: 0, eigenvalues: [] }
  if (k === 1) return { nEff: 1, eigenvalues: [1] }

  const { eigenvalues: rawEigs } = jacobiEigenSymmetric(corrMatrix)
  // Project tiny negative floating-point dust to 0
  const clipped = rawEigs.map((lam) => (lam > 1e-12 ? lam : 0))
  const sum = clipped.reduce((acc, v) => acc + v, 0)
  const sumSq = clipped.reduce((acc, v) => acc + v * v, 0)
  if (sum <= 1e-12 || sumSq <= 1e-12) {
    return { nEff: 1, eigenvalues: clipped }
  }
  const nEff = clamp((sum * sum) / sumSq, 1, k)
  return {
    nEff,
    eigenvalues: clipped.map((v) => round(v, 6)),
  }
}

/**
 * Ledoit-Wolf shrinkage covariance estimator toward the diagonal variance matrix.
 * Guarantees a strictly positive-definite, well-conditioned annualized covariance matrix.
 */
export function ledoitWolfShrinkageCovariance(
  assetDailyReturns: readonly (readonly number[])[],
  annualizationFactor = 252,
  minAnnualizedVol = 0.1,
): { covariance: number[][]; shrinkageDelta: number } {
  const n = assetDailyReturns.length
  if (n === 0) return { covariance: [], shrinkageDelta: 0 }

  const minDailyVar = (minAnnualizedVol * minAnnualizedVol) / annualizationFactor

  // Determine common sample length across assets WITH return history (so one 0-point
  // asset never collapses the entire universe covariance to a diagonal matrix!)
  const maxLen = assetDailyReturns.reduce((m, s) => Math.max(m, s.length), 0)
  const validLens = assetDailyReturns
    .map((s) => s.length)
    .filter((len) => len >= 3)
  const T = validLens.length > 0 ? Math.min(...validLens) : maxLen

  if (!Number.isFinite(T) || T < 3) {
    // Fallback diagonal covariance when return history is absent/short for ALL assets
    const diag = matZeros(n, n)
    for (let i = 0; i < n; i++) {
      const v =
        assetDailyReturns[i]!.length >= 2
          ? sampleVariance(assetDailyReturns[i]!)
          : minDailyVar
      diag[i]![i] = Math.max(v, minDailyVar) * annualizationFactor
    }
    return { covariance: diag, shrinkageDelta: 1 }
  }

  // Demean each asset's return series over the aligned last T observations
  // Assets with <3 points stay zero-padded (contributing 0 off-diagonal cov + floor diagonal variance)
  const means = new Array<number>(n).fill(0)
  const hasHistory = new Array<boolean>(n).fill(false)
  const X: number[][] = Array.from({ length: n }, () => new Array<number>(T).fill(0))
  for (let i = 0; i < n; i++) {
    const series = assetDailyReturns[i]!
    if (series.length < 3) continue
    hasHistory[i] = true
    const offset = series.length - T
    let s = 0
    for (let t = 0; t < T; t++) {
      const val = Number.isFinite(series[offset + t]!) ? series[offset + t]! : 0
      X[i]![t] = val
      s += val
    }
    means[i] = s / T
    for (let t = 0; t < T; t++) {
      X[i]![t] = X[i]![t]! - means[i]!
    }
  }

  // Sample covariance matrix S (daily)
  const S = matZeros(n, n)
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      if (!hasHistory[i] || !hasHistory[j]) {
        if (i === j) S[i]![i] = minDailyVar
        continue
      }
      let sum = 0
      for (let t = 0; t < T; t++) {
        sum += X[i]![t]! * X[j]![t]!
      }
      const cov = sum / Math.max(1, T - 1)
      S[i]![j] = cov
      S[j]![i] = cov
    }
    if (S[i]![i]! < minDailyVar) {
      S[i]![i] = minDailyVar
    }
  }

  // Shrinkage target F: diagonal matrix of sample variances
  const F = matZeros(n, n)
  for (let i = 0; i < n; i++) {
    F[i]![i] = S[i]![i]!
  }

  // Estimate Ledoit-Wolf shrinkage intensity delta* toward diagonal
  let piHat = 0
  let gammaHat = 0
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i !== j) {
        const diff = F[i]![j]! - S[i]![j]!
        gammaHat += diff * diff
        let varS = 0
        for (let t = 0; t < T; t++) {
          const z = X[i]![t]! * X[j]![t]! - S[i]![j]!
          varS += z * z
        }
        piHat += varS / T
      }
    }
  }

  const rawDelta = gammaHat > 1e-16 ? piHat / (T * gammaHat) : 0.35
  // Keep shrinkage within [0.12, 0.88] so PSD stability & inversion conditioning always hold
  const shrinkageDelta = clamp(rawDelta, 0.12, 0.88)

  const shrunk = matZeros(n, n)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const dailyVal = (1 - shrinkageDelta) * S[i]![j]! + shrinkageDelta * F[i]![j]!
      shrunk[i]![j] = dailyVal * annualizationFactor
    }
    // Enforce positive diagonal floor
    const floorAnnualVar = minAnnualizedVol * minAnnualizedVol
    if (shrunk[i]![i]! < floorAnnualVar) {
      shrunk[i]![i] = floorAnnualVar
    }
  }

  return { covariance: shrunk, shrinkageDelta: round(shrinkageDelta, 4) }
}
