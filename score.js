// ============================================================
// 跳び箱AI採点システム
// score.js Ver6.5
// 最新機能統合・構文修正版
//
// 基準データ
// 成功①：D9
// 膝155.0 / 腰1.082 / 着手0.186 / 踏切0.007 / 着地0.029
//
// 成功②：D8
// 膝165.6 / 腰0.000 / 着手0.059 / 踏切0.012 / 着地0.034
//
// 普通①：D7
// 膝151.2 / 腰0.296 / 着手0.104 / 踏切0.012 / 着地0.087
//
// ※3本のみを基準にした「暫定版」
// ============================================================


// ============================================================
// メイン採点
// ============================================================

function calculateDScore(frames, phase) {

    console.log("================================");
    console.log("score.js Ver6.5 採点開始");
    console.log("================================");


    // --------------------------------------------------------
    // データ確認
    // --------------------------------------------------------

    if (!Array.isArray(frames) || frames.length < 5) {

        console.error(
            "骨格フレーム不足:",
            frames
        );

        return null;
    }


    if (!phase) {

        console.error(
            "phaseデータがありません"
        );

        return null;
    }


    console.log(
        "フレーム数:",
        frames.length
    );

    console.log(
        "phase:",
        phase
    );


    // ========================================================
    // 使用フレーム
    // ========================================================

    const takeOffFrame =
        safeFrameIndex(
            phase.takeOff,
            0,
            frames.length - 1
        );

    const handFrame =
        safeFrameIndex(
            phase.handContact,
            Math.floor(frames.length * 0.4),
            frames.length - 1
        );

    const highestHipFrame =
        safeFrameIndex(
            phase.highestHip,
            handFrame,
            frames.length - 1
        );

    const landingFrame =
        safeFrameIndex(
            phase.landing,
            frames.length - 1,
            frames.length - 1
        );


    console.log(
        "使用フレーム",
        {
            takeOffFrame,
            handFrame,
            highestHipFrame,
            landingFrame
        }
    );


    // ========================================================
    // ① 膝
    // ========================================================
const kneeData =
    calculateKneeScore(
        frames,
        handFrame,
        highestHipFrame,
        landingFrame
    );

    // ========================================================
    // ② 腰
    // ========================================================

    const hipData =
        calculateHipScore(
            frames,
            takeOffFrame,
            highestHipFrame
        );


// ========================================================
// ③ 着手
// ========================================================

    const handData =
        calculateHandScore(
            frames,
            phase,
            handFrame
        );


    // ========================================================
    // ④ 踏切
    // ========================================================

    const takeOffData =
        calculateTakeOffScore(
            frames,
            takeOffFrame
        );


    // ========================================================
    // ⑤ 着地
    // ========================================================

    const landingData =
        calculateLandingScore(
            frames,
            landingFrame
        );


    // ========================================================
    // 合計
    // ========================================================
const hasPendingScore =
    handData.score === null;

const totalScore =
    hasPendingScore
        ? null
        : (
            kneeData.score +
            hipData.score +
            handData.score +
            takeOffData.score +
            landingData.score
        );


    // ========================================================
    // 結果
    // ========================================================

    const result = {

       score: totalScore === null ? null : round1(totalScore),

        details: {

            knee:
                kneeData,

            hip:
                hipData,

            hand:
                handData,

            takeOff:
                takeOffData,

            landing:
                landingData

        },

        phase: {

            takeOff:
                takeOffFrame,

            handContact:
                handFrame,

            highestHip:
                highestHipFrame,

            landing:
                landingFrame

        }

    };


    // ========================================================
    // デバッグ
    // ========================================================

    console.log(
        "========== Ver6.5 採点結果 =========="
    );

    console.log(
        "膝:",
        kneeData
    );

    console.log(
        "腰:",
        hipData
    );

    console.log(
        "着手:",
        handData
    );

    console.log(
        "踏切:",
        takeOffData
    );

    console.log(
        "着地:",
        landingData
    );

    console.log(
        "Dスコア:",
        totalScore
    );


    return result;
}


// ============================================================
// ① 膝の伸び
//
// 成功①：155.0
// 成功②：165.6
// 普通①：151.2
//
// 暫定基準
// 160以上 → 2点
// 150以上 → 1点
// 150未満 → 0点
// ============================================================


// ============================================================
// ① 膝の伸び
//
// 成功①：155.0
// 成功②：165.6
// 普通①：151.2
//
// 暫定基準
// 160以上 → 2点
// 150以上 → 1点
// 150未満 → 0点
// ============================================================

// ============================================================
// ① 膝の伸び Ver6.6
//
// 着手後から着地前までの複数フレームを測定
// 左右の膝角度を取得
// visibilityが低いデータは除外
// 中央値で評価
//
// 暫定基準
// 160以上 → 2点
// 150以上 → 1点
// 150未満 → 0点
// ============================================================
function calculateKneeScore(
    frames,
    handFrame,
    highestHipFrame,
    landingFrame
) {
    if (!Array.isArray(frames) || frames.length === 0) {
        return {
            score: 0,
            value: null,
            measured: "取得できませんでした",
            text: "膝角度を確認できませんでした。",
            thresholds: { good: 160, fair: 150 },
            candidateCount: 0,
            selectedFrame: null
        };
    }

    const start = Math.max(
        0,
        Math.round(Number(handFrame)) + 1
    );

    const end = Math.min(
        frames.length - 1,
        Math.round(Number(landingFrame)) - 1
    );

    const candidates = [];

    for (let i = start; i <= end; i++) {
        const angle = getKneeAngle(frames[i]);

        if (
            Number.isFinite(angle) &&
            angle >= 0 &&
            angle <= 180
        ) {
            candidates.push({
                angle: angle,
                frameIndex: i
            });
        }
    }

    if (candidates.length === 0) {
        return {
            score: 0,
            value: null,
            measured: "取得できませんでした",
            text: "膝角度を確認できませんでした。",
            thresholds: { good: 160, fair: 150 },
            candidateCount: 0,
            selectedFrame: null
        };
    }

    const sortedAngles = candidates
        .map(item => item.angle)
        .sort((a, b) => a - b);

    const middle = Math.floor(sortedAngles.length / 2);

    const median = sortedAngles.length % 2 === 0
        ? (sortedAngles[middle - 1] + sortedAngles[middle]) / 2
        : sortedAngles[middle];

    const targetFrame = Number(highestHipFrame);

    let selectedFrame = candidates[0].frameIndex;

    if (Number.isFinite(targetFrame)) {
        selectedFrame = candidates.reduce((best, item) => {
            return Math.abs(item.frameIndex - targetFrame) <
                Math.abs(best - targetFrame)
                ? item.frameIndex
                : best;
        }, candidates[0].frameIndex);
    }

    let score = 0;
    let text = "膝の伸びを確認しましょう。";

    if (median >= 160) {
        score = 2;
        text = "膝がよく伸びています。";
    } else if (median >= 150) {
        score = 1;
        text = "膝はある程度伸びています。もう少し伸ばすことを意識しましょう。";
    }

    return {
        score: score,
        value: round1(median),
        measured:
            "膝角度：" +
            round1(median) +
            "°（測定候補 " +
            candidates.length +
            "件）",
        text: text,
        thresholds: { good: 160, fair: 150 },
        candidateCount: candidates.length,
        selectedFrame: selectedFrame
    };
}
// ============================================================
// 膝角度が取得できなかった場合
// ============================================================

function createKneeFailure() {

    return {
        score: 0,

        value: null,

        measured:
            "取得できませんでした",

        text:
            "膝角度を確認できませんでした。",

        candidateCount: 0,

        selectedFrame: null,

        threshold0:
            "150°未満",

        threshold1:
            "150°以上160°未満",

        threshold2:
            "160°以上"
    };
}

// ============================================================
// ② 腰の位置
//
// 成功①：1.082
// 成功②：0.000
// 普通①：0.296
//
// 成功②が0なので、単純な閾値だけでは決めない。
// 現時点では比較的安全な暫定基準とする。
// ============================================================

function calculateHipScore(
    frames,
    takeOffFrame,
    highestFrame
) {

    // --------------------------------------------------------
    // フレームからランドマーク配列を取得
    // --------------------------------------------------------

    function getLandmarks(frame) {

        if (!frame) {
            return null;
        }

        if (Array.isArray(frame)) {
            return frame;
        }

        if (Array.isArray(frame.landmarks)) {
            return frame.landmarks;
        }

        if (Array.isArray(frame.poseLandmarks)) {
            return frame.poseLandmarks;
        }

        if (
            frame.results &&
            Array.isArray(frame.results.poseLandmarks)
        ) {
            return frame.results.poseLandmarks;
        }

        return null;
    }


    // --------------------------------------------------------
    // 踏切フレーム
    // --------------------------------------------------------

    const takeFrame =
        getFrame(
            frames,
            takeOffFrame
        );

    const takeHip =
        getHipCenter(
            takeFrame
        );


    if (!takeHip) {

        return {

            score: 0,

            value: null,

            measured:
                "取得できませんでした",

            text:
                "腰の位置を確認しましょう。",

            threshold0:
                "0.10未満",

            threshold1:
                "0.10以上0.20未満",

            threshold2:
                "0.20以上"

        };
    }


    // --------------------------------------------------------
    // 踏切時の身体サイズを取得
    // 肩の中心～腰の中心
    // --------------------------------------------------------

    const takeLandmarks =
        getLandmarks(
            takeFrame
        );


    let bodyScale = 0.20;


    if (
        takeLandmarks &&
        takeLandmarks[11] &&
        takeLandmarks[12] &&
        takeLandmarks[23] &&
        takeLandmarks[24]
    ) {

        const shoulderX =
            (
                takeLandmarks[11].x +
                takeLandmarks[12].x
            ) / 2;

        const shoulderY =
            (
                takeLandmarks[11].y +
                takeLandmarks[12].y
            ) / 2;

        const hipX =
            (
                takeLandmarks[23].x +
                takeLandmarks[24].x
            ) / 2;

        const hipY =
            (
                takeLandmarks[23].y +
                takeLandmarks[24].y
            ) / 2;


        const dx =
            hipX -
            shoulderX;

        const dy =
            hipY -
            shoulderY;


        const scale =
            Math.sqrt(
                dx * dx +
                dy * dy
            );


        if (
            Number.isFinite(scale) &&
            scale > 0.03 &&
            scale < 1
        ) {

            bodyScale =
                scale;
        }
    }


    // --------------------------------------------------------
    // 最高点付近を複数フレーム確認
    //
    // ★ここだけ変更
    //
    // 最高点の「前」を広めに確認し、
    // 最高点の「後」は2フレームだけ確認する
    //
    // highestFrame - 6 ～ highestFrame + 2
    // --------------------------------------------------------

    const centerIndex =
        Math.max(
            0,
            Math.min(
                frames.length - 1,
                Number(highestFrame)
            )
        );


    const riseCandidates = [];


    for (
        let offset = -6;
        offset <= 2;
        offset++
    ) {

        const index =
            centerIndex +
            offset;


        if (
            index < 0 ||
            index >= frames.length
        ) {
            continue;
        }


        const frame =
            getFrame(
                frames,
                index
            );


        const hip =
            getHipCenter(
                frame
            );


        if (!hip) {
            continue;
        }


        if (
            !Number.isFinite(hip.y)
        ) {
            continue;
        }


        // ----------------------------------------------------
        // 腰の上昇量
        // ----------------------------------------------------

        const rawRise =
            takeHip.y -
            hip.y;


        if (
            !Number.isFinite(rawRise)
        ) {
            continue;
        }


        // ----------------------------------------------------
        // 身体サイズで正規化
        // ----------------------------------------------------

        const normalizedRise =
            rawRise /
            bodyScale;


        if (
            Number.isFinite(normalizedRise) &&
            normalizedRise >= 0 &&
            normalizedRise <= 3
        ) {

            riseCandidates.push(
                normalizedRise
            );
        }
    }


    // --------------------------------------------------------
    // 有効データなし
    // --------------------------------------------------------

    if (
        riseCandidates.length === 0
    ) {

        return {

            score: 0,

            value: null,

            measured:
                "取得できませんでした",

            text:
                "腰の位置を確認しましょう。",

            threshold0:
                "0.10未満",

            threshold1:
                "0.10以上0.20未満",

            threshold2:
                "0.20以上"

        };
    }


    // --------------------------------------------------------
    // 上昇量を並べ替え
    // --------------------------------------------------------

    riseCandidates.sort(
        (a, b) =>
            a - b
    );


    // --------------------------------------------------------
    // 上位3フレームの平均
    // --------------------------------------------------------

    const useCount =
        Math.min(
            3,
            riseCandidates.length
        );


    const topValues =
        riseCandidates.slice(
            riseCandidates.length -
            useCount
        );


    const measured =
        topValues.reduce(
            (sum, value) =>
                sum + value,
            0
        ) /
        topValues.length;


    // --------------------------------------------------------
    // 異常値対策
    // --------------------------------------------------------

    if (
        !Number.isFinite(measured) ||
        measured < 0 ||
        measured > 3
    ) {

        return {

            score: 0,

            value: null,

            measured:
                "取得できませんでした",

            text:
                "腰の位置を確認しましょう。",

            threshold0:
                "0.10未満",

            threshold1:
                "0.10以上0.20未満",

            threshold2:
                "0.20以上"

        };
    }


    // --------------------------------------------------------
    // 腰の評価
    //
    // 0.10未満       → 0点
    // 0.10以上0.20未満 → 1点
    // 0.20以上       → 2点
    // --------------------------------------------------------

    let score = 0;
    let text = "";


    if (
        measured >= 0.20
    ) {

        score = 2;

        text =
            "跳び越す動作で腰が十分に上がっています。";

    }

    else if (
        measured >= 0.10
    ) {

        score = 1;

        text =
            "腰は上がっています。さらに腰を高く保つことを意識しましょう。";

    }

    else {

        score = 0;

        text =
            "腰の位置を確認しましょう。";
    }


    // --------------------------------------------------------
    // 結果
    // --------------------------------------------------------

    return {

        score: score,

        value:
            round3(
                measured
            ),

        measured:
            round3(
                measured
            ),

        text:
            text,

        threshold0:
            "0.10未満",

        threshold1:
            "0.10以上0.20未満",

        threshold2:
            "0.20以上"

    };
}

// ============================================================
// ③ 着手位置
//
// 着手判定 Ver6.4
//
// 改良内容
// ・phase.jsが選んだ着手フレームを基準にする
// ・その前後の候補フレームも比較する
// ・最も「着手らしい」候補を採用する
// ・1フレームだけの誤判定に引っ張られにくくする
// ・candidateCount / selectedFrame / likelihood は維持
// ・他4項目の採点ロジックは変更しない
// ============================================================

// ============================================================
// ③ 着手位置
//
// 着手判定 Ver6.5
//
// 改良内容
// ・phase.jsの着手候補を使用
// ・候補フレームの「連続性」を評価
// ・1フレームだけの孤立候補を弱くする
// ・連続した候補グループを作る
// ・最も着手動作らしい連続グループを選択
// ・グループ中央付近を着手フレームとして採用
// ・実測値は採用フレームから取得
// ・candidateCount / selectedFrame / likelihood を維持
// ・他4項目の採点ロジックは変更しない
// ============================================================

// ============================================================
// ③ 着手位置
//
// 着手候補の「連続性」を利用した判定
//
// 今回の追加機能
// ・選択着手フレームを確定した直後に
//   pose.js の診断表示へ渡す
// ・選択着手フレームに対応する動画時間を表示
// ============================================================

function calculateHandScore(
    frames,
    phase,
    handFrame
) {

    // --------------------------------------------------------
    // 着手位置の測定信頼性を確認
    // phase.jsで推定座標と判定された場合は採点しない
    // --------------------------------------------------------

    if (
        phase &&
        phase.handMeasurementReliable === false
    ) {
        console.warn(
            "着手位置：推定座標または測定不能のため判定保留"
        );

        return {
            score: null,
            value: null,
            measured: "判定保留",
            text: "跳び箱の位置を正確に検出できなかったため、着手位置は判定保留です。",
            candidateCount: Array.isArray(phase.handCandidates)
                ? phase.handCandidates.length
                : 0,
            selectedFrame: handFrame,
            likelihood: null,
            handX: null,
            handY: null,
            placementText: "跳び箱の検出が不確かなため判定保留"
        };
    }

    // --------------------------------------------------------
    // フレームデータ確認
    // --------------------------------------------------------

    if (
        !Array.isArray(frames) ||
        frames.length === 0
    ) {

        return {

            score: 0,

            value: null,

            measured:
                "取得できませんでした",

            text:
                "着手位置を確認しましょう。",

            candidateCount: 0,

            selectedFrame:
                handFrame,

            likelihood: null

        };

    }


    // --------------------------------------------------------
    // phase.jsから着手候補を取得
    // --------------------------------------------------------

    const candidates =
        getHandCandidates(
            phase
        );


    const candidateCount =
        candidates.length;


    // --------------------------------------------------------
    // phase.jsが選択した着手フレーム
    // --------------------------------------------------------

    const baseFrame =
        Number.isFinite(
            Number(handFrame)
        )
            ? Math.round(
                Number(handFrame)
            )
            : Math.floor(
                frames.length * 0.4
            );


    // --------------------------------------------------------
    // 候補を整理
    // --------------------------------------------------------

    const candidateMap =
        new Map();


    for (
        let i = 0;
        i < candidates.length;
        i++
    ) {

        const candidate =
            candidates[i];


        const frameNumber =
            getCandidateFrame(
                candidate
            );


        const likelihood =
            getCandidateLikelihood(
                candidate
            );


        if (
            !Number.isFinite(
                frameNumber
            )
        ) {

            continue;

        }


        const frame =
            Math.round(
                frameNumber
            );


        if (
            frame < 0 ||
            frame >= frames.length
        ) {

            continue;

        }


        const existing =
            candidateMap.get(
                frame
            );


        // 同じフレームが複数ある場合
        // likelihoodが高い方を残す

        if (
            !existing
        ) {

            candidateMap.set(

                frame,

                {

                    frame:
                        frame,

                    likelihood:
                        Number.isFinite(
                            likelihood
                        )
                            ? likelihood
                            : NaN

                }

            );

        }

        else if (
            !Number.isFinite(
                existing.likelihood
            ) &&
            Number.isFinite(
                likelihood
            )
        ) {

            existing.likelihood =
                likelihood;

        }

        else if (
            Number.isFinite(
                likelihood
            ) &&
            Number.isFinite(
                existing.likelihood
            ) &&
            likelihood >
            existing.likelihood
        ) {

            existing.likelihood =
                likelihood;

        }

    }


    // --------------------------------------------------------
    // 候補フレームを昇順に並べる
    // --------------------------------------------------------

    const candidateList =
        Array.from(
            candidateMap.values()
        )
        .sort(
            function(a, b) {

                return (
                    a.frame -
                    b.frame
                );

            }
        );


    // --------------------------------------------------------
    // 候補がない場合
    // --------------------------------------------------------

    if (
        candidateList.length === 0
    ) {

        const fallbackFrame =
            Math.max(
                0,
                Math.min(
                    frames.length - 1,
                    baseFrame
                )
            );


        const fallback =
            getFrame(
                frames,
                fallbackFrame
            );


        const fallbackMeasured =
            getHandMeasuredValue(
                fallback
            );


        // 診断表示
        if (
            typeof window.showSelectedHandFrameTime ===
            "function"
        ) {

            window.showSelectedHandFrameTime(
                fallbackFrame
            );

        }


        if (
            !Number.isFinite(
                fallbackMeasured
            )
        ) {

            return {

                score: 0,

                value: null,

                measured:
                    "取得できませんでした",

                text:
                    "着手位置を確認しましょう。",

                candidateCount:
                    candidateCount,

                selectedFrame:
                    fallbackFrame,

                likelihood:
                    null

            };

        }


        return {

            score: 0,

            value:
                round3(
                    fallbackMeasured
                ),

            measured:
                round3(
                    fallbackMeasured
                ),

            text:
                "着手位置を確認しましょう。",

            candidateCount:
                candidateCount,

            selectedFrame:
                fallbackFrame,

            likelihood:
                null

        };

    }


    // --------------------------------------------------------
    // 連続候補グループを作る
    //
    // 1フレーム飛んでも
    // 同じグループとして扱う
    // --------------------------------------------------------

    const groups = [];

    let currentGroup = [];


    for (
        let i = 0;
        i < candidateList.length;
        i++
    ) {

        const candidate =
            candidateList[i];


        if (
            currentGroup.length === 0
        ) {

            currentGroup.push(
                candidate
            );

            continue;

        }


        const previous =
            currentGroup[
                currentGroup.length - 1
            ];


        const gap =
            candidate.frame -
            previous.frame;


        if (
            gap <= 2
        ) {

            currentGroup.push(
                candidate
            );

        }

        else {

            groups.push(
                currentGroup
            );


            currentGroup = [
                candidate
            ];

        }

    }


    if (
        currentGroup.length > 0
    ) {

        groups.push(
            currentGroup
        );

    }


    // --------------------------------------------------------
    // 最良グループを選択
    // --------------------------------------------------------

    let bestGroup =
        null;


    let bestGroupScore =
        -Infinity;


    for (
        let i = 0;
        i < groups.length;
        i++
    ) {

        const group =
            groups[i];


        if (
            group.length === 0
        ) {

            continue;

        }


        const firstFrame =
            group[0].frame;


        const lastFrame =
            group[
                group.length - 1
            ].frame;


        const centerFrame =
            (
                firstFrame +
                lastFrame
            ) / 2;


        // ----------------------------------------------------
        // 最大likelihood
        // ----------------------------------------------------

        let maxLikelihood =
            NaN;


        let totalLikelihood =
            0;


        let likelihoodCount =
            0;


        for (
            let j = 0;
            j < group.length;
            j++
        ) {

            const likelihood =
                group[j].likelihood;


            if (
                Number.isFinite(
                    likelihood
                )
            ) {

                if (
                    !Number.isFinite(
                        maxLikelihood
                    ) ||
                    likelihood >
                    maxLikelihood
                ) {

                    maxLikelihood =
                        likelihood;

                }


                totalLikelihood +=
                    likelihood;


                likelihoodCount++;

            }

        }


        const averageLikelihood =
            likelihoodCount > 0
                ? totalLikelihood /
                  likelihoodCount
                : 5;


        // ----------------------------------------------------
        // 連続性スコア
        // ----------------------------------------------------

        const continuityScore =
            group.length;


        // ----------------------------------------------------
        // phase.jsの着手フレームとの距離
        // ----------------------------------------------------

        const distanceFromBase =
            Math.abs(
                centerFrame -
                baseFrame
            );


        const distancePenalty =
            distanceFromBase *
            0.20;


        // ----------------------------------------------------
        // グループ評価
        // ----------------------------------------------------

        const groupScore =
            continuityScore * 1.5 +
            averageLikelihood * 0.5 -
            distancePenalty;


        if (
            groupScore >
            bestGroupScore
        ) {

            bestGroupScore =
                groupScore;


            bestGroup = {

                group:
                    group,

                firstFrame:
                    firstFrame,

                lastFrame:
                    lastFrame,

                centerFrame:
                    centerFrame,

                maxLikelihood:
                    maxLikelihood,

                averageLikelihood:
                    averageLikelihood,

                distanceFromBase:
                    distanceFromBase,

                groupScore:
                    groupScore

            };

        }

    }



    // --------------------------------------------------------
    // グループが決まらなかった場合
    // --------------------------------------------------------

    if (
        !bestGroup
    ) {

        const fallbackFrame =
            Math.max(
                0,
                Math.min(
                    frames.length - 1,
                    baseFrame
                )
            );


        const fallback =
            getFrame(
                frames,
                fallbackFrame
            );


        const fallbackMeasured =
            getHandMeasuredValue(
                fallback
            );


        // 診断表示
        if (
            typeof window.showSelectedHandFrameTime ===
            "function"
        ) {

            window.showSelectedHandFrameTime(
                fallbackFrame
            );

        }


        if (
            !Number.isFinite(
                fallbackMeasured
            )
        ) {

            return {

                score: 0,

                value: null,

                measured:
                    "取得できませんでした",

                text:
                    "着手位置を確認しましょう。",

                candidateCount:
                    candidateCount,

                selectedFrame:
                    fallbackFrame,

                likelihood:
                    null

            };

        }


        return {

            score: 0,

            value:
                round3(
                    fallbackMeasured
                ),

            measured:
                round3(
                    fallbackMeasured
                ),

            text:
                "着手位置を確認しましょう。",

            candidateCount:
                candidateCount,

            selectedFrame:
                fallbackFrame,

            likelihood:
                null

        };

    }


    // --------------------------------------------------------
    // 選択した連続グループ
    // --------------------------------------------------------

    const selectedGroup =
        bestGroup.group;


    // --------------------------------------------------------
    // グループ中央フレーム
    // --------------------------------------------------------

    let selectedFrame =
        Math.round(
            bestGroup.centerFrame
        );


    // --------------------------------------------------------
    // phase.jsのbaseFrameが
    // グループ内にあればbaseFrameを優先
    // --------------------------------------------------------

    const baseIsInsideGroup =
        selectedGroup.some(
            function(candidate) {

                return (
                    candidate.frame ===
                    baseFrame
                );

            }
        );


    if (
        baseIsInsideGroup
    ) {

        selectedFrame =
            baseFrame;

    }


    // --------------------------------------------------------
    // フレーム範囲内に収める
    // --------------------------------------------------------

    selectedFrame =
        Math.max(
            0,
            Math.min(
                frames.length - 1,
                selectedFrame
            )
        );


    // ========================================================
    // ★今回追加
    //
    // 最終的に選ばれた着手フレームを
    // pose.jsへ渡す
    //
    // ここで初めて
    //
    // 選択着手フレーム：13
    // ↓
    // 着手動画時間：○○○秒
    //
    // が表示される
    // ========================================================

    if (
        typeof window.showSelectedHandFrameTime ===
        "function"
    ) {

        window.showSelectedHandFrameTime(
            selectedFrame
        );

    }


   
    // --------------------------------------------------------
    // 選択フレームから実測値を取得
    // --------------------------------------------------------

    let selectedFrameData = getFrame(
        frames,
        selectedFrame
    );

    let measured = getHandMeasuredValue(
        selectedFrameData
    );

    // --------------------------------------------------------
    // 中央フレームに値がない場合は、
    // グループ内から最も近い有効フレームを探す
    // --------------------------------------------------------

    if (!Number.isFinite(measured)) {

        let nearestCandidate = null;
        let nearestDistance = Infinity;

        for (
            let i = 0;
            i < selectedGroup.length;
            i++
        ) {

            const candidate = selectedGroup[i];

            const frameData = getFrame(
                frames,
                candidate.frame
            );

            const candidateMeasured =
                getHandMeasuredValue(frameData);

            if (!Number.isFinite(candidateMeasured)) {
                continue;
            }

            const distance = Math.abs(
                candidate.frame - selectedFrame
            );

            if (distance < nearestDistance) {

                nearestDistance = distance;

                nearestCandidate = {
                    frame: candidate.frame,
                    measured: candidateMeasured,
                    likelihood: candidate.likelihood
                };

            }

        }

        if (nearestCandidate) {

            selectedFrame = nearestCandidate.frame;
            measured = nearestCandidate.measured;

            if (
                typeof window.showSelectedHandFrameTime ===
                "function"
            ) {
                window.showSelectedHandFrameTime(
                    selectedFrame
                );
            }
        }
    }


    // --------------------------------------------------------
    // 最終的に採用したフレームを取得
    // --------------------------------------------------------

    selectedFrameData = getFrame(
        frames,
        selectedFrame
    );

    // --------------------------------------------------------
    // 手首の位置を取得
    // --------------------------------------------------------

    const landmarks = getLandmarks(
        selectedFrameData
    );

      // --------------------------------------------------------
    // 着手位置の取得を改良
    // 選択フレームの前後2フレームも確認する
    // --------------------------------------------------------
// --------------------------------------------------------
// 手首の位置を取得
// 実際に採用されたフレームと採点フレームを統一する
// --------------------------------------------------------

const handPoints =
    getHandPointsFromNearbyFrames(
        frames,
        selectedFrame,
        selectedGroup
    );

// 左右の手首が同じフレームから取得できた場合、
// そのフレームを正式な採用フレームにする
if (
    handPoints.leftFrame != null &&
    handPoints.rightFrame != null &&
    handPoints.leftFrame === handPoints.rightFrame
) {
    selectedFrame = handPoints.leftFrame;

    // 採用フレームのデータも更新
    selectedFrameData = getFrame(
        frames,
        selectedFrame
    );

    // 採用フレームに合わせて実測値を更新
    measured = getHandMeasuredValue(
        selectedFrameData
    );

    // 動画時間の表示も更新
    if (
        typeof window.showSelectedHandFrameTime ===
        "function"
    ) {
        window.showSelectedHandFrameTime(
            selectedFrame
        );
    }
}

    let handPlacement = {
        score: 0,
        x: null,
        y: null,
        text: "手の位置を確認できません。"
    };

    if (
        typeof evaluateHandPlacement === "function"
    ) {
        handPlacement = evaluateHandPlacement(
            selectedFrameData,
            handPoints
        );
    }

    // --------------------------------------------------------
    // 選択フレームの時間を表示
    // --------------------------------------------------------

    if (
        typeof window.showSelectedHandFrameTime ===
        "function"
    ) {
        window.showSelectedHandFrameTime(
            selectedFrame
        );
    }

    // --------------------------------------------------------
    // 選択フレームのlikelihood
    // --------------------------------------------------------

    let selectedLikelihood = NaN;

    for (
        let i = 0;
        i < selectedGroup.length;
        i++
    ) {
        if (
            selectedGroup[i].frame === selectedFrame
        ) {
            selectedLikelihood =
                selectedGroup[i].likelihood;

            break;
        }
    }

    if (!Number.isFinite(selectedLikelihood)) {
        selectedLikelihood = bestGroup.maxLikelihood;
    }

    // --------------------------------------------------------
    // 着手位置の評価結果を返す
    // --------------------------------------------------------

    return {
        score: handPlacement.score,

        value: Number.isFinite(measured)
            ? round3(measured)
            : null,

        measured: Number.isFinite(measured)
            ? round3(measured)
            : "未測定",

        text: handPlacement.text,
        candidateCount: candidateCount,
        selectedFrame: selectedFrame,

        likelihood: Number.isFinite(selectedLikelihood)
            ? selectedLikelihood
            : null,

        handX: handPlacement.x ?? null,
        handY: handPlacement.y ?? null,
        placementText: handPlacement.text
    };

}

    
// ============================================================
// ④ 両足踏切
//
// 現在の実測値だけでは
// 成功②と普通①が同じ0.012。
// したがって過剰な閾値変更はしない。
//
// 左右足の同時性を優先。
// ============================================================

// ④ 両足踏切
//
// 現在の実測値だけでは
// 成功②と普通①が同じ0.012。
// したがって過剰な閾値変更はしない。
//
// 左右足の同時性を優先。
// ============================================================

function calculateTakeOffScore(
    frames,
    frameIndex
) {

    // ========================================================
    // 踏切周辺の候補フレーム
    // ========================================================

    const start =
        Math.max(
            0,
            frameIndex - 3
        );

    const end =
        Math.min(
            frames.length - 1,
            frameIndex + 3
        );


    const candidates = [];


    for (
        let i = start;
        i <= end;
        i++
    ) {

        const frame =
            getFrame(
                frames,
                i
            );


        if (!frame) {

            continue;

        }


        // ----------------------------------------------------
        // 左右足首の差
        // ----------------------------------------------------

        // ----------------------------------------------------
        // 左右足首の差を直接計算
        // calculateTakeOffDifference()には依存しない
        // ----------------------------------------------------

        let measured = NaN;

        // フレームに保存されている値を優先
        const directTakeOffValues = [

            frame.takeOffMeasured,
            frame.takeOffValue,
            frame.footDifference,
            frame.footDiff,
            frame.takeoffDifference

        ];

        for (
            let j = 0;
            j < directTakeOffValues.length;
            j++
        ) {

            const value =
                Number(
                    directTakeOffValues[j]
                );

            if (
                Number.isFinite(value)
            ) {

                measured =
                    Math.abs(value);

                break;

            }

        }


        // 保存値がなければ
        // 左右足首のY座標から計算
        if (
            !Number.isFinite(measured)
        ) {

            const takeOffLandmarks =
                getLandmarks(frame);

            if (
                takeOffLandmarks &&
                takeOffLandmarks.length >= 29 &&
                takeOffLandmarks[27] &&
                takeOffLandmarks[28]
            ) {

                const leftY =
                    Number(
                        takeOffLandmarks[27].y
                    );

                const rightY =
                    Number(
                        takeOffLandmarks[28].y
                    );

                if (
                    Number.isFinite(leftY) &&
                    Number.isFinite(rightY)
                ) {

                    measured =
                        Math.abs(
                            leftY - rightY
                        );

                }

            }

        }


        if (
            !Number.isFinite(
                measured
            )
        ) {

            continue;

        }


        // ----------------------------------------------------
        // visibility確認
        // ----------------------------------------------------

        const landmarks =
            getLandmarks(
                frame
            );


        let visibility =
            1;


        if (
            landmarks &&
            landmarks[27] &&
            landmarks[28]
        ) {

            const leftVisibility =
                Number(
                    landmarks[27]
                        .visibility
                );


            const rightVisibility =
                Number(
                    landmarks[28]
                        .visibility
                );


            const values =
                [];


            if (
                Number.isFinite(
                    leftVisibility
                )
            ) {

                values.push(
                    leftVisibility
                );

            }


            if (
                Number.isFinite(
                    rightVisibility
                )
            ) {

                values.push(
                    rightVisibility
                );

            }


            if (
                values.length > 0
            ) {

                visibility =
                    values.reduce(
                        (a, b) =>
                            a + b,
                        0
                    ) /
                    values.length;

            }

        }


        // ----------------------------------------------------
        // visibilityが低すぎるフレームは除外
        // ----------------------------------------------------

        if (
            visibility < 0.45
        ) {

            continue;

        }


        // ----------------------------------------------------
        // 踏切フレームからの距離
        // ----------------------------------------------------

        const distance =
            Math.abs(
                i -
                frameIndex
            );


        // ----------------------------------------------------
        // 候補スコア
        //
        // 左右差が小さい
        // ＋
        // phase.jsの踏切フレームに近い
        // ＋
        // visibilityが高い
        // ----------------------------------------------------

        const differenceScore =
            measured * 100;


        const distancePenalty =
            distance * 0.8;


        const visibilityPenalty =
            (
                1 -
                visibility
            ) * 2;


        const candidateScore =
            differenceScore +
            distancePenalty +
            visibilityPenalty;


        candidates.push({

            frame:
                i,

            measured:
                measured,

            visibility:
                visibility,

            distance:
                distance,

            candidateScore:
                candidateScore

        });

    }

// ========================================================
// 候補なし
// ========================================================

if (
    candidates.length === 0
) {

    return {

        score: 0,

        value: null,

        measured:
            "取得できませんでした",

        text:
            "踏切の状態を確認しましょう。",

        threshold0:
            "0.030より大きい",

        threshold1:
            "0.015より大きく0.030以下",

        threshold2:
            "0.015以下"

    };

}


// ========================================================
// 一番踏切らしい候補を選択
// ========================================================

candidates.sort(
    (a, b) =>
        a.candidateScore -
        b.candidateScore
);


const best =
    candidates[0];


const measured =
    best.measured;


// ========================================================
// 採点
// ========================================================

let score = 0;

let text = "";


if (
    measured <= 0.015
) {

    score = 2;

    text =
        "両足をそろえて踏み切れています。";

}

else if (
    measured <= 0.030
) {

    score = 1;

    text =
        "両足踏切に近づいています。両足をそろえることを意識しましょう。";

}

else {

    score = 0;

    text =
        "両足をそろえて踏み切ることを意識しましょう。";

}


// ========================================================
// 診断ログ
// ========================================================

console.log(
    "========== 踏切判定 Ver6.3.1 =========="
);

console.log(
    "phase踏切フレーム:",
    frameIndex
);

console.log(
    "候補数:",
    candidates.length
);

console.log(
    "選択踏切フレーム:",
    best.frame
);

console.log(
    "踏切実測値:",
    measured
);

console.log(
    "visibility:",
    best.visibility
);

console.log(
    "踏切点:",
    score
);


// ========================================================
// 結果
// ========================================================

return {

    score:
        score,

    value:
        round3(
            measured
        ),

    measured:
        round3(
            measured
        ),

    text:
        text,

    threshold0:
        "0.030より大きい",

    threshold1:
        "0.015より大きく0.030以下",

    threshold2:
        "0.015以下",

    selectedFrame:
        best.frame,

    candidateCount:
        candidates.length

};

}

// ============================================================
// ⑤ 着地の安定
//
// 成功①：0.029
// 成功②：0.034
// 普通①：0.087
//
// 現時点で最も差が見えやすい項目。
// 暫定基準
//
// 0.05以下 → 2点
// 0.05～0.10 → 1点
// 0.10超 → 0点
// ============================================================

// ============================================================
// 着地判定 Ver6.3.2
// 着地判定だけ改良
//
// 改良内容
// ・着地フレーム周辺を複数フレーム確認
// ・1フレームだけの異常値に引っ張られにくくする
// ・中央値を利用して安定性を評価
// ・他4項目の採点ロジックは変更しない
// ============================================================

// ============================================================
// 着地スコア 改良版
//
// ・短い動画に対応
// ・着地フレームの前後を広めに確認
// ・visibility 0.45未満でも、座標が有効なら候補として利用
// ・極端に信頼度の低い値だけ除外
// ・中央値で1フレームの誤認識を抑える
// ・評価基準そのものは変更しない
//
// 0.05以下       → 2点
// 0.05～0.10     → 1点
// 0.10超         → 0点
// ============================================================

function calculateLandingScore(
    frames,
    frameIndex
) {

    // --------------------------------------------------------
    // 基本チェック
    // --------------------------------------------------------

    if (
        !Array.isArray(frames) ||
        frames.length === 0
    ) {

        return {

            score: 0,

            value: null,

            measured:
                "取得できませんでした",

            text:
                "着地の安定を確認しましょう。",

            threshold0:
                "0.10より大きい",

            threshold1:
                "0.05より大きく0.10以下",

            threshold2:
                "0.05以下"

        };

    }


    // --------------------------------------------------------
    // 着地フレームを安全に取得
    // --------------------------------------------------------

    const landingFrame =
        safeFrameIndex(
            frameIndex,
            frames.length - 1,
            frames.length - 1
        );


    // --------------------------------------------------------
    // 短い動画に対応するため、
    // 着地フレームの前後4フレームを見る
    //
    // 例：
    // landingFrame = 18
    // → 14～19を確認
    // --------------------------------------------------------

    const start =
        Math.max(
            0,
            landingFrame - 4
        );


    const end =
        Math.min(
            frames.length - 1,
            landingFrame + 1
        );


    const values = [];


    // --------------------------------------------------------
    // 着地周辺を確認
    // --------------------------------------------------------

    for (
        let i = start;
        i <= end;
        i++
    ) {

        const frame =
            frames[i];


        if (!frame) {
            continue;
        }


        // ====================================================
        // ① pose.js等ですでに着地値が保存されている場合
        // ====================================================

        const directValues = [

            frame.landingMeasured,

            frame.landingValue,

            frame.landingDifference,

            frame.landingDiff

        ];


        let directFound = false;


        for (
            let j = 0;
            j < directValues.length;
            j++
        ) {

            const value =
                Number(
                    directValues[j]
                );


            if (
                Number.isFinite(value) &&
                value >= 0 &&
                value <= 2
            ) {

                values.push(
                    Math.abs(value)
                );

                directFound = true;

                break;

            }

        }


        if (directFound) {
            continue;
        }


        // ====================================================
        // ② ランドマークから左右足首を取得
        // ====================================================

        const landmarks =
            getLandmarks(
                frame
            );


        if (
            !landmarks ||
            landmarks.length < 29
        ) {

            continue;

        }


        const left =
            landmarks[27];

        const right =
            landmarks[28];


        if (
            !left ||
            !right
        ) {

            continue;

        }


        // ----------------------------------------------------
        // visibility
        //
        // 以前：0.45未満は完全除外
        //
        // 今回：0.20未満だけ除外
        // ----------------------------------------------------

        const leftVisibility =
            left.visibility !== undefined
                ? Number(
                    left.visibility
                )
                : 1;


        const rightVisibility =
            right.visibility !== undefined
                ? Number(
                    right.visibility
                )
                : 1;


        if (
            !Number.isFinite(
                leftVisibility
            ) ||
            !Number.isFinite(
                rightVisibility
            )
        ) {

            continue;

        }


        if (
            leftVisibility < 0.20 ||
            rightVisibility < 0.20
        ) {

            continue;

        }


        // ----------------------------------------------------
        // 座標を取得
        // ----------------------------------------------------

        const leftX =
            Number(left.x);

        const leftY =
            Number(left.y);

        const rightX =
            Number(right.x);

        const rightY =
            Number(right.y);


        if (
            !Number.isFinite(leftX) ||
            !Number.isFinite(leftY) ||
            !Number.isFinite(rightX) ||
            !Number.isFinite(rightY)
        ) {

            continue;

        }


        // ----------------------------------------------------
        // 左右足首の距離
        // ----------------------------------------------------

// ----------------------------------------------------
// 左右足首の距離
// ----------------------------------------------------

const dx =
    leftX -
    rightX;


const dy =
    leftY -
    rightY;


const distance =
    Math.sqrt(
        dx * dx +
        dy * dy
    );


if (
    !Number.isFinite(distance)
) {

    continue;

}


// ----------------------------------------------------
// 明らかな異常値を除外
// ----------------------------------------------------

if (
    distance > 1.0
) {

    continue;

}


values.push(
    distance
);

}


// ========================================================
// データが1つも取れなかった場合
// ========================================================

if (
    values.length === 0
) {

    return {

        score: 0,

        value: null,

        measured:
            "取得できませんでした",

        text:
            "着地の安定を確認しましょう。",

        threshold0:
            "0.10より大きい",

        threshold1:
            "0.05より大きく0.10以下",

        threshold2:
            "0.05以下",

        landingFrame:
            landingFrame,

        candidateCount:
            0

    };

}


// ========================================================
// 中央値
// ========================================================

const sortedValues =
    [...values].sort(
        (a, b) => a - b
    );


const middle =
    Math.floor(
        sortedValues.length / 2
    );


let measured;


if (
    sortedValues.length % 2 === 0
) {

    measured =
        (
            sortedValues[middle - 1] +
            sortedValues[middle]
        ) / 2;

}

else {

    measured =
        sortedValues[middle];

}


// ========================================================
// 着地評価
//
// 既存基準を維持
// ========================================================

let score = 0;

let text = "";


if (
    measured <= 0.05
) {

    score = 2;

    text =
        "着地が安定しています。";

}

else if (
    measured <= 0.10
) {

    score = 1;

    text =
        "着地できています。両足をそろえると、さらに安定します。";

}

else {

    score = 0;

    text =
        "着地では両足を安定させることを意識しましょう。";

}


// ========================================================
// 診断
// ========================================================

console.log(
    "========== 着地判定 改良版 =========="
);

console.log(
    "phase着地フレーム:",
    frameIndex
);

console.log(
    "実際に評価した範囲:",
    start,
    "～",
    end
);

console.log(
    "取得できた着地値:",
    values
);

console.log(
    "着地候補数:",
    values.length
);

console.log(
    "着地中央値:",
    measured
);

console.log(
    "着地点:",
    score
);


// ========================================================
// 結果
// ========================================================

return {

    score:
        score,

    value:
        round3(
            measured
        ),

    measured:
        round3(
            measured
        ),

    text:
        text,

    threshold0:
        "0.10より大きい",

    threshold1:
        "0.05より大きく0.10以下",

    threshold2:
        "0.05以下",

    landingFrame:
        landingFrame,

    candidateCount:
        values.length

};

}


// ============================================================
// 膝角度取得
// ============================================================

// ============================================================
// 膝角度取得 Ver6.6
//
// MediaPipeランドマーク
// 左：股関節23・膝25・足首27
// 右：股関節24・膝26・足首28
// ============================================================
function getKneeAngle(frame) {
    const landmarks = getLandmarks(frame);

    if (!Array.isArray(landmarks) || landmarks.length < 29) {
        return null;
    }

    const getPoint = (index) => {
        const p = landmarks[index];

        if (
            !p ||
            !Number.isFinite(Number(p.x)) ||
            !Number.isFinite(Number(p.y))
        ) {
            return null;
        }

        const visibility =
            p.visibility == null ? 1 : Number(p.visibility);

        if (
            !Number.isFinite(visibility) ||
            visibility < 0.40
        ) {
            return null;
        }

        return {
            x: Number(p.x),
            y: Number(p.y)
        };
    };

    const angles = [];

    const sides = [
        [23, 25, 27],
        [24, 26, 28]
    ];

    sides.forEach(([hipIndex, kneeIndex, ankleIndex]) => {
        const hip = getPoint(hipIndex);
        const knee = getPoint(kneeIndex);
        const ankle = getPoint(ankleIndex);

        if (!hip || !knee || !ankle) {
            return;
        }

        const angle = calculateAngle(hip, knee, ankle);

        if (
            Number.isFinite(angle) &&
            angle >= 0 &&
            angle <= 180
        ) {
            angles.push(angle);
        }
    });

    if (angles.length === 0) {
        return null;
    }

    return angles.reduce((sum, angle) => sum + angle, 0) / angles.length;
}
// ============================================================
// 腰中心取得
// ============================================================

function getHipCenter(frame) {

    if (!frame) {

        return null;

    }


    // utils.js等の関数がある場合
    if (
        typeof window.getHipCenter ===
        "function" &&
        window.getHipCenter !==
        getHipCenter
    ) {

        try {

            const result =
                window.getHipCenter(
                    frame
                );


            if (
                result &&
                Number.isFinite(
                    Number(result.x)
                ) &&
                Number.isFinite(
                    Number(result.y)
                )
            ) {

                return {

                    x:
                        Number(result.x),

                    y:
                        Number(result.y)

                };

            }

        }

        catch (e) {

            console.warn(
                "既存getHipCenterエラー:",
                e
            );

        }

    }


    const landmarks =
        getLandmarks(frame);


    if (
        !landmarks ||
        landmarks.length < 25
    ) {

        return null;

    }


    const left =
        landmarks[23];

    const right =
        landmarks[24];


    if (
        !left ||
        !right
    ) {

        return null;

    }


    return {

        x:
            (
                Number(left.x) +
                Number(right.x)
            ) / 2,

        y:
            (
                Number(left.y) +
                Number(right.y)
            ) / 2

    };
}


// ============================================================
// 着手位置の実測値を取得
// ============================================================

function getHandMeasuredValue(frame) {

    if (!frame) {
        return NaN;
    }

    const values = [
        frame.handMeasured,
        frame.handBoxDistance
    ];

    for (let i = 0; i < values.length; i++) {

        // null・undefined・空文字は無効値として扱う
        if (
            values[i] === null ||
            values[i] === undefined ||
            values[i] === ""
        ) {
            continue;
        }

        const value = Number(values[i]);

        if (Number.isFinite(value)) {
            return Math.abs(value);
        }
    }

    return NaN;
}
// ============================================================
// 着地差
// ============================================================

function calculateLandingDifference(
    frames,
    landingFrame
) {

    if (
        !Array.isArray(frames) ||
        frames.length === 0
    ) {

        return NaN;

    }


    const index =
        safeFrameIndex(
            landingFrame,
            frames.length - 1,
            frames.length - 1
        );


    // --------------------------------------------------------
    // まず既存の着地データを探す
    // --------------------------------------------------------

    const target =
        frames[index];


    if (target) {

        const directValues = [

            target.landingMeasured,

            target.landingValue,

            target.landingDifference,

            target.landingDiff

        ];


        for (
            let i = 0;
            i < directValues.length;
            i++
        ) {

            const value =
                Number(
                    directValues[i]
                );


            if (
                Number.isFinite(value)
            ) {

                return Math.abs(value);

            }

        }

    }


    // --------------------------------------------------------
    // 最終フレーム周辺の左右足の広がりを計算
    // --------------------------------------------------------

    const start =
        Math.max(
            0,
            index - 2
        );

    const end =
        Math.min(
            frames.length - 1,
            index + 1
        );


    const values = [];


    for (
        let i = start;
        i <= end;
        i++
    ) {

        const frame =
            frames[i];


        const landmarks =
            getLandmarks(frame);


        if (
            !landmarks ||
            landmarks.length < 29
        ) {

            continue;

        }


        const left =
            landmarks[27];

        const right =
            landmarks[28];


        if (
            !left ||
            !right
        ) {

            continue;

        }


        const dx =
            Number(left.x) -
            Number(right.x);

        const dy =
            Number(left.y) -
            Number(right.y);


        const distance =
            Math.sqrt(
                dx * dx +
                dy * dy
            );


        if (
            Number.isFinite(distance)
        ) {

            values.push(
                distance
            );

        }

    }


    if (
        values.length === 0
    ) {

        return NaN;

    }


    // --------------------------------------------------------
    // 着地時の足のばらつき
    // --------------------------------------------------------
    const average =
        values.reduce(
            (a, b) => a + b,
            0
        ) /
        values.length;

    console.log(
        "着地差の候補値:",
        values
    );

    console.log(
        "着地差の平均:",
        average
    );

    return average;
}


// ============================================================
// 着手候補取得
// ============================================================

function getHandCandidates(phase) {

    if (!phase) {

        return [];

    }


    const candidates = [

        phase.handCandidates,

        phase.handContactCandidates,

        phase.candidates,

        phase.handCandidateList

    ];


    for (
        let i = 0;
        i < candidates.length;
        i++
    ) {

        if (
            Array.isArray(
                candidates[i]
            )
        ) {

            return candidates[i];

        }

    }


    return [];
}


// ============================================================
// 候補フレーム取得
// ============================================================

function getCandidateFrame(candidate) {

    if (!candidate) {

        return NaN;

    }


    const values = [

        candidate.frame,

        candidate.frameIndex,

        candidate.index,

        candidate.frameNumber

    ];


    for (
        let i = 0;
        i < values.length;
        i++
    ) {

        const value =
            Number(
                values[i]
            );


        if (
            Number.isFinite(value)
        ) {

            return value;

        }

    }


    return NaN;
}


// ============================================================
// 着手らしさ取得
// ============================================================

function getCandidateLikelihood(
    candidate
) {

    if (!candidate) {

        return NaN;

    }


    const values = [

        candidate.likelihood,

        candidate.handLikelihood,

        candidate.handScore,

        candidate.score,

        candidate.handness

    ];


    for (
        let i = 0;
        i < values.length;
        i++
    ) {

        const value =
            Number(
                values[i]
            );


        if (
            Number.isFinite(value)
        ) {

            return value;

        }

    }


    return NaN;
}


// ============================================================
// frameからlandmarks取得
// ============================================================

function getLandmarks(frame) {

    if (!frame) {

        return null;

    }


    if (
        Array.isArray(frame)
    ) {

        return frame;

    }


    const possible = [

        frame.landmarks,

        frame.poseLandmarks,

        frame.keypoints,

        frame.results &&
        frame.results.poseLandmarks

    ];


    for (
        let i = 0;
        i < possible.length;
        i++
    ) {

        if (
            Array.isArray(
                possible[i]
            )
        ) {

            return possible[i];

        }

    }


    return null;
}


// ============================================================
// フレーム取得
// ============================================================

function getFrame(
    frames,
    index
) {

    if (
        !Array.isArray(frames) ||
        frames.length === 0
    ) {

        return null;

    }


    const safeIndex =
        safeFrameIndex(
            index,
            0,
            frames.length - 1
        );


    return frames[safeIndex];

}


// ============================================================
// 安全なフレーム番号
// ============================================================

function safeFrameIndex(
    value,
    fallback,
    max
) {

    const number =
        Number(value);


    if (
        !Number.isFinite(number)
    ) {

        return fallback;

    }


    return Math.max(
        0,
        Math.min(
            Math.round(number),
            max
        )
    );

}


// ============================================================
// 角度計算
// ============================================================

function calculateAngle(
    a,
    b,
    c
) {

    if (
        !a ||
        !b ||
        !c
    ) {

        return NaN;

    }


    const abx =
        Number(a.x) -
        Number(b.x);

    const aby =
        Number(a.y) -
        Number(b.y);

    const cbx =
        Number(c.x) -
        Number(b.x);

    const cby =
        Number(c.y) -
        Number(b.y);


    const abLength =
        Math.sqrt(
            abx * abx +
            aby * aby
        );


    const cbLength =
        Math.sqrt(
            cbx * cbx +
            cby * cby
        );


    if (
        abLength === 0 ||
        cbLength === 0
    ) {

        return NaN;

    }


    let cosine =
        (
            abx * cbx +
            aby * cby
        ) /
        (
            abLength *
            cbLength
        );


    cosine =
        Math.max(
            -1,
            Math.min(
                1,
                cosine
            )
        );


    return (
        Math.acos(
            cosine
        ) *
        180 /
        Math.PI
    );

}


// ============================================================
// 数値丸め
// ============================================================

function round1(value) {

    const number =
        Number(value);


    if (
        !Number.isFinite(number)
    ) {

        return null;

    }


    return Number(
        number.toFixed(1)
    );

}


function round3(value) {

    const number =
        Number(value);


    if (
        !Number.isFinite(number)
    ) {

        return null;

    }


    return Number(
        number.toFixed(3)
    );

}


// ========================================================
// 着手位置の評価
// 評価範囲は動画に合わせて設定する
// 座標は画像全体を 0～1 とした正規化座標
// ========================================================

function getHandPointsFromNearbyFrames(
    frames,
    selectedFrame,
    selectedGroup
) {
    const result = {
        left: null,
        right: null,
        leftFrame: null,
        rightFrame: null
    };

    if (!Array.isArray(frames) || frames.length === 0) {
        return result;
    }

    const base = Number(selectedFrame);

    if (!Number.isFinite(base)) {
        return result;
    }

    // --------------------------------------------------------
    // 調査対象フレームを集める
    // --------------------------------------------------------

    const frameNumbers = new Set();

    for (let offset = -2; offset <= 2; offset++) {
        const index = Math.round(base) + offset;

        if (index >= 0 && index < frames.length) {
            frameNumbers.add(index);
        }
    }

    if (Array.isArray(selectedGroup)) {
        selectedGroup.forEach(candidate => {
            const index = Number(candidate?.frame);

            if (
                Number.isFinite(index) &&
                Math.abs(index - base) <= 2 &&
                index >= 0 &&
                index < frames.length
            ) {
                frameNumbers.add(Math.round(index));
            }
        });
    }

    const frameList = Array.from(frameNumbers)
        .sort((a, b) => Math.abs(a - base) - Math.abs(b - base));

    // --------------------------------------------------------
    // 座標の有効性
    // --------------------------------------------------------

    function validPoint(point) {
        return (
            point &&
            Number.isFinite(Number(point.x)) &&
            Number.isFinite(Number(point.y))
        );
    }

    function validBox(box) {
        return (
            box &&
            Number.isFinite(Number(box.x)) &&
            Number.isFinite(Number(box.y)) &&
            Number.isFinite(Number(box.width)) &&
            Number.isFinite(Number(box.height)) &&
            Number(box.width) > 0 &&
            Number(box.height) > 0
        );
    }

    // --------------------------------------------------------
    // 同一フレームから左右の手首を取得
    // --------------------------------------------------------

function getWrist(frame, side) {
    if (!frame) return null;

    // 左右ともMediaPipeの同一形式の骨格座標を使用
    const landmarks = getLandmarks(frame);

    if (!Array.isArray(landmarks)) {
        return null;
    }

    const index = side === "left" ? 15 : 16;
    const point = landmarks[index];

    if (!validPoint(point)) {
        return null;
    }

    const visibility =
        point.visibility == null ? 1 : Number(point.visibility);

    if (!Number.isFinite(visibility) || visibility < 0.20) {
        return null;
    }

    return {
        x: Number(point.x),
        y: Number(point.y),
        visibility
    };
}


    // --------------------------------------------------------
    // 同一フレームに左右手首・跳び箱があるか確認
    // --------------------------------------------------------

    const validCandidates = [];

    for (const index of frameList) {
        const frame = frames[index];

        if (!frame) {
            continue;
        }

        const leftWrist = getWrist(frame, "left");
        const rightWrist = getWrist(frame, "right");
              const box = frame.vaultBox;

        // 推定座標は着手位置の採点に使用しない
        if (frame.vaultBoxEstimated === true) {
            continue;
        }

        // 通常検出された跳び箱座標が必須
        if (
            frame.vaultBoxDetected !== true ||
            !validPoint(leftWrist) ||
            !validPoint(rightWrist) ||
            !validBox(box)
        ) {
            continue;
        }

        const leftX =
            (Number(leftWrist.x) - Number(box.x)) /
            Number(box.width);

        const leftY =
            (Number(leftWrist.y) - Number(box.y)) /
            Number(box.height);

        const rightX =
            (Number(rightWrist.x) - Number(box.x)) /
            Number(box.width);

        const rightY =
            (Number(rightWrist.y) - Number(box.y)) /
            Number(box.height);

        if (
            !Number.isFinite(leftX) ||
            !Number.isFinite(leftY) ||
            !Number.isFinite(rightX) ||
            !Number.isFinite(rightY)
        ) {
            continue;
        }

        const leftVisibility =
            leftWrist.visibility == null
                ? 1
                : Number(leftWrist.visibility);

        const rightVisibility =
            rightWrist.visibility == null
                ? 1
                : Number(rightWrist.visibility);

        if (
            !Number.isFinite(leftVisibility) ||
            !Number.isFinite(rightVisibility) ||
            leftVisibility < 0.20 ||
            rightVisibility < 0.20
        ) {
            continue;
        }

        validCandidates.push({
            frame: index,
            left: { x: leftX, y: leftY },
            right: { x: rightX, y: rightY },
            visibility:
                (leftVisibility + rightVisibility) / 2,
            distanceFromBase: Math.abs(index - base)
        });
    }

    // --------------------------------------------------------
    // 有効な同一フレームがない場合
    // --------------------------------------------------------

    if (validCandidates.length === 0) {
        console.warn(
            "着手位置：同一フレームで左右手首と跳び箱を取得できませんでした。"
        );

        return result;
    }

    // --------------------------------------------------------
    // 基準フレームに近く、検出信頼度が高いものを選択
    // --------------------------------------------------------

    validCandidates.sort((a, b) => {
        if (a.distanceFromBase !== b.distanceFromBase) {
            return a.distanceFromBase - b.distanceFromBase;
        }

        return b.visibility - a.visibility;
    });

    const selected = validCandidates[0];

    result.left = selected.left;
    result.right = selected.right;
    result.leftFrame = selected.frame;
    result.rightFrame = selected.frame;

    console.log("========== 同一フレーム手首診断 ==========");
    console.log("基準フレーム:", base);
    console.log("採用フレーム:", selected.frame);
    console.log("左手首:", selected.left);
    console.log("右手首:", selected.right);
    console.log(
        "左右手首間距離:",
        Math.sqrt(
            Math.pow(selected.left.x - selected.right.x, 2) +
            Math.pow(selected.left.y - selected.right.y, 2)
        )
    );
    console.log("跳び箱情報:", frames[selected.frame].vaultBox);

    return result;
}


function evaluateHandPlacement(frame, pointsOverride) {

    if (!frame && !pointsOverride) {
        return {
            score: 0,
            x: null,
            y: null,
            text: "原因：フレームデータを取得できません。"
        };
    }

    const left =
        pointsOverride?.left ||
        frame?.leftHandPositionRelativeToVault;

    const right =
        pointsOverride?.right ||
        frame?.rightHandPositionRelativeToVault;

    function validPoint(point) {
        return (
            point &&
            Number.isFinite(Number(point.x)) &&
            Number.isFinite(Number(point.y))
        );
    }

    // 従来の採点基準を維持
    const TARGET_MIN = 0.68;
    const TARGET_MAX = 0.90;

    const OUTER_MIN = 0.60;
    const OUTER_MAX = 0.98;

    if (!validPoint(left) || !validPoint(right)) {
        return {
            score: 0,
            x: null,
            y: null,
            text: "原因：同一フレームで左右両方の手首を取得できません。"
        };
    }

    const leftX = Number(left.x);
    const leftY = Number(left.y);
    const rightX = Number(right.x);
    const rightY = Number(right.y);

    const leftTarget =
        leftX >= TARGET_MIN && leftX <= TARGET_MAX;

    const rightTarget =
        rightX >= TARGET_MIN && rightX <= TARGET_MAX;

    const leftOuter =
        leftX >= OUTER_MIN && leftX <= OUTER_MAX;

    const rightOuter =
        rightX >= OUTER_MIN && rightX <= OUTER_MAX;

    let score = 0;
    let text = "";

    if (leftTarget && rightTarget) {
        score = 2;
        text = "着手位置：左右とも目標位置です（2点）。";
    } else if (leftOuter && rightOuter) {
        score = 1;
        text = "着手位置：天板上ですが、目標位置から外れています（1点）。";
    } else {
        score = 0;
        text = "着手位置：評価範囲から外れています（0点）。";
    }

    const x = (leftX + rightX) / 2;
    const y = (leftY + rightY) / 2;

    // 左右の手首の横方向の距離
const wristDistance = Math.abs(
    leftX - rightX
);

    text +=
        ` 左手X=${leftX.toFixed(3)}` +
        ` / 右手X=${rightX.toFixed(3)}` +
        ` / 左右距離=${wristDistance.toFixed(3)}`;

    if (
        pointsOverride?.leftFrame != null &&
        pointsOverride?.rightFrame != null
    ) {
        text += `（採用フレーム：${pointsOverride.leftFrame}）`;
    }

    return {
        score: score,
        x: x,
        y: y,
        leftX: leftX,
        leftY: leftY,
        rightX: rightX,
        rightY: rightY,
        wristDistance: wristDistance,
        text: text
    };
}


// ============================================================
// 公開
// ============================================================

window.calculateDScore =
    calculateDScore;


console.log(
    "================================"
);

console.log(
    "score.js Ver6.5 読み込み成功"
);

console.log(
    "最新機能統合・構文修正版"
);

console.log(
    "================================"
);