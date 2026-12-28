
// ============================================================
// 跳び箱AI採点システム
// forwardRollScore.js Ver2.2
//
// 台上前転専用・動作特徴量による暫定採点
//
// 評価項目
// ① 踏切
// ② 着手
// ③ 回転姿勢
// ④ 腰・脚の通過
// ⑤ 着地
//
// 各項目2点・合計10点
//
// Ver2.2 修正
// ・forwardRollMetrics.js の特徴量を採点に使用
// ・5項目の評価関数を実装
// ・2点／1点／0点／判定不能に対応
// ・必要データ不足時は判定不能
// ・検出信頼度を技の得点に変換しない
// ・教師確認が必要な項目を明示
// ============================================================

(function () {

    "use strict";

    const VERSION = "2.2";

    const CONFIG = {

        MIN_CONFIDENCE: 0.35,

               // 踏切
        TAKEOFF_MOVEMENT_THRESHOLD: 0.02,
        TAKEOFF_HIP_RISE_EXCELLENT: 0.02,
        TAKEOFF_ANKLE_RISE_MINIMUM: -0.01,

        // 着手
        HAND_X_DIFFERENCE_EXCELLENT: 0.15,
        HAND_Y_DIFFERENCE_EXCELLENT: 0.26,

        HAND_X_DIFFERENCE_PARTIAL: 0.30,
        HAND_Y_DIFFERENCE_PARTIAL: 0.35,

        // 回転姿勢
        ROTATION_TUCK_ANGLE: 120,
        ROTATION_EXTENSION_CHANGE: 20,
        ROTATION_TRUNK_CHANGE: 90,

// Ver2.2追加
ROTATION_MIN_KNEE_FRAMES: 3,

        // 腰・脚の通過
        BODY_PASS_ABOVE_BOX: 0,

        // 着地
        LANDING_STABLE_MOVEMENT: 0.05,
        LANDING_PARTIAL_MOVEMENT: 0.08

    };

    // --------------------------------------------------------
    // 基本処理
    // --------------------------------------------------------

    function number(value) {

        if (
            value === null ||
            value === undefined ||
            value === ""
        ) {
            return null;
        }

        const n = Number(value);

        return Number.isFinite(n) ? n : null;
    }

    function average(values) {

        const valid = values
            .map(number)
            .filter(v => v !== null);

        if (valid.length === 0) return null;

        return valid.reduce(
            (sum, value) => sum + value,
            0
        ) / valid.length;
    }

    function difference(a, b) {

        if (
            number(a) === null ||
            number(b) === null
        ) {
            return null;
        }

        return Math.abs(a - b);
    }

    function isDetected(event) {

        return !!(
            event &&
            typeof event === "object" &&
            event.detected === true
        );
    }

    function getConfidence(event) {

        if (!isDetected(event)) return null;

        const confidence = number(event.confidence);

        if (
            confidence === null ||
            confidence < 0 ||
            confidence > 1
        ) {
            return null;
        }

        return confidence;
    }

    function isReliable(event) {

        const confidence = getConfidence(event);

        return (
            confidence !== null &&
            confidence >= CONFIG.MIN_CONFIDENCE
        );
    }

    function getMetric(metrics, key) {

        if (!metrics || !metrics.metrics) {
            return null;
        }

        const item = metrics.metrics[key];

        if (
            !item ||
            item.available !== true
        ) {
            return null;
        }

        return item;
    }

    // --------------------------------------------------------
    // 特徴量の取得
    // --------------------------------------------------------

    function getMetricsResult() {

        if (
            typeof window.getLastForwardRollMetricsResult ===
            "function"
        ) {

            try {

                const result =
                    window.getLastForwardRollMetricsResult();

                if (
                    result &&
                    result.success === true &&
                    result.metrics
                ) {
                    return result;
                }

            } catch (error) {

                console.warn(
                    "特徴量取得エラー",
                    error
                );

            }
        }

        return null;
    }

    // --------------------------------------------------------
    // 共通結果
    // --------------------------------------------------------

    function makeResult(
        label,
        score,
        status,
        reason,
        event,
        features
    ) {

        return {

            label: label,

            score: score,

            status: status,

            confidence: getConfidence(event),

            frame: event?.frame ?? null,

            time: event?.time ?? null,

            reason: reason,

            text: reason,

            features: features || {}

        };
    }

    function unknown(label, reason, event) {

        return makeResult(
            label,
            null,
            "判定不能",
            reason,
            event,
            {}
        );
    }

    function scored(
        label,
        score,
        reason,
        event,
        features
    ) {

        return makeResult(
            label,
            score,
            score === 2
                ? "良好"
                : score === 1
                    ? "一部確認"
                    : "要確認",
            reason,
            event,
            features
        );
    }

    // --------------------------------------------------------
    // ① 踏切
    //
    // 足首・腰の上昇量から動作特徴を評価する。
    // 両足同時の踏切は教師が動画で確認する。
    // --------------------------------------------------------

    function evaluateTakeOff(event, metrics) {

        if (!isDetected(event)) {

            return unknown(
                "踏切",
                "踏切候補を検出できませんでした。",
                event
            );
        }

        if (!isReliable(event)) {

            return unknown(
                "踏切",
                "踏切候補の検出信頼度が不足しています。",
                event
            );
        }

        const metric = getMetric(metrics, "takeOff");

        if (!metric) {

            return unknown(
                "踏切",
                "踏切の特徴量を取得できませんでした。",
                event
            );
        }

        const ankleRise = number(metric.ankleRise);
        const hipRise = number(metric.hipRise);

        if (
            ankleRise === null ||
            hipRise === null
        ) {

            return unknown(
                "踏切",
                "足首または腰の移動量が不足しています。",
                event
            );
        }

              const ankleMoving =
            ankleRise >= CONFIG.TAKEOFF_MOVEMENT_THRESHOLD;

        const hipMoving =
            hipRise >= CONFIG.TAKEOFF_MOVEMENT_THRESHOLD;

        // 腰の上昇を踏切動作の中心的な特徴として評価
        const hipRiseExcellent =
            hipRise >= CONFIG.TAKEOFF_HIP_RISE_EXCELLENT;

        // 足首が大きく下降している場合は満点にしない
        const ankleMovementAcceptable =
            ankleRise >= CONFIG.TAKEOFF_ANKLE_RISE_MINIMUM;

        let score;
        let reason;
if (
    hipRiseExcellent &&
    ankleMovementAcceptable
) {

    score = 2;

    reason =
        "腰の上昇と足首の動きを確認しました。両足で同時に踏み切れているかは動画で確認してください。";

} else if (ankleMoving || hipMoving) {

    score = 1;

    reason =
        "足首または腰の上昇が確認できました。踏切動作の連動について動画で確認してください。";

} else {

    score = 0;

    reason =
        "踏切候補前後の足首・腰の上昇が十分に確認できませんでした。";

}
        return scored(
            "踏切",
            score,
            reason,
            event,
            {
                ankleRise: ankleRise,
                hipRise: hipRise,
                footSeparation:
                    number(metric.footSeparation)
            }
        );
    }

    // --------------------------------------------------------
    // ② 着手
    //
    // 左右手首の位置関係を評価する。
    // 実際の接触・支持は教師が動画で確認する。
    // --------------------------------------------------------

    function evaluateHandContact(event, metrics) {

        if (!isDetected(event)) {

            return unknown(
                "着手",
                "着手候補を検出できませんでした。",
                event
            );
        }

        if (!isReliable(event)) {

            return unknown(
                "着手",
                "着手候補の検出信頼度が不足しています。",
                event
            );
        }

        const metric = getMetric(metrics, "handContact");

        if (!metric) {

            return unknown(
                "着手",
                "手首の特徴量を取得できませんでした。",
                event
            );
        }

        if (
            metric.bothWristsVisible !== true ||
            !metric.leftWrist ||
            !metric.rightWrist
        ) {

            return unknown(
                "着手",
                "左右両方の手首を確認できません。両手の位置を分析できないため判定を保留します。",
                event
            );
        }

        const xDifference =
            difference(
                metric.leftWrist.x,
                metric.rightWrist.x
            );

        const yDifference =
            difference(
                metric.leftWrist.y,
                metric.rightWrist.y
            );

        if (
            xDifference === null ||
            yDifference === null
        ) {

            return unknown(
                "着手",
                "左右の手首位置を比較できませんでした。",
                event
            );
        }

        let score;
        let reason;

        if (
            xDifference <= CONFIG.HAND_X_DIFFERENCE_EXCELLENT &&
            yDifference <= CONFIG.HAND_Y_DIFFERENCE_EXCELLENT
        ) {

            score = 2;

            reason =
                "左右の手首位置が近いことを確認しました。両手の着手と支持姿勢は動画で確認してください。";

        } else if (
            xDifference <= CONFIG.HAND_X_DIFFERENCE_PARTIAL &&
            yDifference <= CONFIG.HAND_Y_DIFFERENCE_PARTIAL
        ) {

            score = 1;

            reason =
                "左右の手首位置に差があります。両手の着手位置を動画で確認してください。";

        } else {

            score = 0;

            reason =
                "左右の手首位置に大きな差があります。着手姿勢を動画で確認してください。";

        }

        return scored(
            "着手",
            score,
            reason,
            event,
            {
                leftWrist: metric.leftWrist,
                rightWrist: metric.rightWrist,
                xDifference: xDifference,
                yDifference: yDifference,
                bothWristsVisible: true
            }
        );
    }

    
    // --------------------------------------------------------
    // ③ 回転姿勢
    // Ver2.2
    //
    // 回転区間全体の最小膝角度と伸展量を評価する。
    // 左右の膝の検出状況も記録する。
    // --------------------------------------------------------

    function evaluateRotation(
        start,
        end,
        metrics
    ) {

        if (
            !isDetected(start) ||
            !isDetected(end)
        ) {

            return unknown(
                "回転姿勢",
                "回転の開始または終了を検出できませんでした。",
                start
            );
        }

        if (
            !isReliable(start) ||
            !isReliable(end)
        ) {

            return unknown(
                "回転姿勢",
                "回転の検出信頼度が不足しています。",
                start
            );
        }

        const metric = getMetric(metrics, "rotation");

        if (!metric) {

            return unknown(
                "回転姿勢",
                "回転姿勢の特徴量を取得できませんでした。",
                start
            );
        }

        // 回転開始・終了時の角度
        const startKnee = number(
            metric.kneeAnglesStart?.average
        );

        const endKnee = number(
            metric.kneeAnglesEnd?.average
        );

        // 回転中の最小膝角度
        const minimumKnee = number(
            metric.minimumKneeAngle
        );

        // 最小膝角度から終了時までの伸展量
        const extensionFromMinimum = number(
            metric.kneeExtensionFromMinimum
        );

        // 体幹回転量
        const trunkChange = number(
            metric.trunkAngleChange
        );

        // 膝角度が取得できたフレーム数
        const validKneeFrameCount = number(
            metric.validKneeFrameCount
        );

        const leftKneeFrameCount = number(
            metric.leftKneeFrameCount
        );

        const rightKneeFrameCount = number(
            metric.rightKneeFrameCount
        );

        // 必要な情報が不足している場合
        if (
            minimumKnee === null ||
            extensionFromMinimum === null ||
            trunkChange === null ||
            validKneeFrameCount === null ||
            validKneeFrameCount < CONFIG.ROTATION_MIN_KNEE_FRAMES
        ) {

            return unknown(
                "回転姿勢",
                "回転中の膝角度を十分なフレーム数で取得できませんでした。",
                start
            );
        }

        // 回転中に膝が曲がったか
        const kneeTucked =
            minimumKnee <= CONFIG.ROTATION_TUCK_ANGLE;

        // 最も曲がった状態から膝が伸びたか
        const kneeExtended =
            extensionFromMinimum >=
            CONFIG.ROTATION_EXTENSION_CHANGE;

        // 体幹が回転したか
        const trunkRotated =
            trunkChange >= CONFIG.ROTATION_TRUNK_CHANGE;

        let score;
        let reason;

        if (
            kneeTucked &&
            kneeExtended &&
            trunkRotated
        ) {

            score = 2;

            reason =
                "回転中に膝が曲がり、その後の伸展と体幹の回転が確認できました。身体の丸まりや回転の滑らかさは動画で確認してください。";

        } else if (
            (kneeTucked && kneeExtended) ||
            (kneeTucked && trunkRotated) ||
            (kneeExtended && trunkRotated)
        ) {

            score = 1;

            reason =
                "回転に関する特徴の一部を確認できました。膝の曲がり・伸展と回転姿勢を動画で確認してください。";

        } else {

            score = 0;

            reason =
                "回転姿勢の特徴が十分に確認できませんでした。膝の曲がりと伸展、体幹の回転を動画で確認してください。";

        }

        return scored(
            "回転姿勢",
            score,
            reason,
            start,
            {
                // 従来の数値
                kneeAngleStart: startKnee,
                kneeAngleEnd: endKnee,

                // 新しい回転中の数値
                minimumKneeAngle: minimumKnee,

                minimumKneeAngleFrame:
                    metric.minimumKneeAngleFrame,

                minimumKneeAngleIndex:
                    metric.minimumKneeAngleIndex,

                kneeExtensionFromMinimum:
                    extensionFromMinimum,

                // 左右の膝の情報
                minimumLeftKneeAngle:
                    number(metric.minimumLeftKneeAngle),

                minimumRightKneeAngle:
                    number(metric.minimumRightKneeAngle),

                leftKneeFrameCount:
                    leftKneeFrameCount,

                rightKneeFrameCount:
                    rightKneeFrameCount,

                validKneeFrameCount:
                    validKneeFrameCount,

                // 体幹
                trunkAngleChange: trunkChange,

                // 判定根拠
                kneeTucked: kneeTucked,
                kneeExtended: kneeExtended,
                trunkRotated: trunkRotated
            }
        );
    }

    // --------------------------------------------------------
    // ④ 腰・脚の通過
    //
    // 跳び箱に対する腰・膝の位置を評価する。
    // 2次元位置だけで完全な通過を確定しない。
    // --------------------------------------------------------

    function evaluateBodyPass(event, metrics) {

        if (!isDetected(event)) {

            return unknown(
                "腰・脚の通過",
                "腰・脚の通過候補を検出できませんでした。",
                event
            );
        }

        if (!isReliable(event)) {

            return unknown(
                "腰・脚の通過",
                "通過候補の検出信頼度が不足しています。",
                event
            );
        }

        const metric = getMetric(metrics, "bodyPass");

        if (!metric) {

            return unknown(
                "腰・脚の通過",
                "腰・脚の位置情報を取得できませんでした。",
                event
            );
        }

        const hip = metric.hipRelativeToBox;
        const knee = metric.kneeRelativeToBox;
        const ankle = metric.ankleRelativeToBox;

        if (
            !hip ||
            !knee ||
            !ankle ||
            number(hip.y) === null ||
            number(knee.y) === null ||
            number(ankle.y) === null
        ) {

            return unknown(
                "腰・脚の通過",
                "腰・膝・足首の位置情報が不足しています。",
                event
            );
        }

        const hipAbove =
            hip.y < CONFIG.BODY_PASS_ABOVE_BOX;

        const kneeAbove =
            knee.y < CONFIG.BODY_PASS_ABOVE_BOX;

        const ankleAbove =
            ankle.y < CONFIG.BODY_PASS_ABOVE_BOX;

        let score;
        let reason;

        if (
            hipAbove &&
            kneeAbove
        ) {

            score = 2;

            reason =
                "腰と膝が跳び箱上面より上に位置する特徴を確認しました。脚全体の通過は動画で確認してください。";

        } else if (
            hipAbove ||
            kneeAbove ||
            ankleAbove
        ) {

            score = 1;

            reason =
                "腰または脚の一部が跳び箱上面より上に位置する特徴を確認しました。腰と脚の通過を動画で確認してください。";

        } else {

            score = 0;

            reason =
                "腰・膝・足首が跳び箱上面より上に位置する特徴を確認できませんでした。通過動作を動画で確認してください。";

        }

        return scored(
            "腰・脚の通過",
            score,
            reason,
            event,
            {
                hipRelativeToBox: hip,
                kneeRelativeToBox: knee,
                ankleRelativeToBox: ankle,
                hipAbove: hipAbove,
                kneeAbove: kneeAbove,
                ankleAbove: ankleAbove
            }
        );
    }

    // --------------------------------------------------------
    // ⑤ 着地
    //
    // 着地候補後の足首・腰の移動量を評価する。
    // 実際の接地と両足着地は教師が動画で確認する。
    // --------------------------------------------------------

    function evaluateLanding(event, metrics) {

        if (!isDetected(event)) {

            return unknown(
                "着地",
                "着地候補を検出できませんでした。",
                event
            );
        }

        if (!isReliable(event)) {

            return unknown(
                "着地",
                "着地候補の検出信頼度が不足しています。",
                event
            );
        }

        const metric = getMetric(metrics, "landing");

        if (!metric) {

            return unknown(
                "着地",
                "着地の特徴量を取得できませんでした。",
                event
            );
        }

        const ankleMovement = number(
            metric.ankleMovementAfterCandidate
        );

        const hipMovement = number(
            metric.hipMovementAfterCandidate
        );

        if (
            ankleMovement === null ||
            hipMovement === null
        ) {

            return unknown(
                "着地",
                "着地後の足首または腰の移動量を取得できませんでした。",
                event
            );
        }

        if (metric.bothAnklesVisible !== true) {

            return unknown(
                "着地",
                "左右両方の足首を確認できません。両足着地の判定は保留します。",
                event
            );
        }

        let score;
        let reason;

        if (
            ankleMovement <= CONFIG.LANDING_STABLE_MOVEMENT &&
            hipMovement <= CONFIG.LANDING_STABLE_MOVEMENT
        ) {

            score = 2;

            reason =
                "着地候補後の足首と腰の移動が小さいことを確認しました。両足で着地し安定しているかは動画で確認してください。";

        } else if (
            ankleMovement <= CONFIG.LANDING_PARTIAL_MOVEMENT &&
            hipMovement <= CONFIG.LANDING_PARTIAL_MOVEMENT
        ) {

            score = 1;

            reason =
                "着地候補後に一定の移動が確認されました。着地姿勢の安定性を動画で確認してください。";

        } else {

            score = 0;

            reason =
                "着地候補後の足首または腰の移動が大きくなっています。着地後の安定性を動画で確認してください。";

        }

        return scored(
            "着地",
            score,
            reason,
            event,
            {
                ankleMovement: ankleMovement,
                hipMovement: hipMovement,
                bothAnklesVisible: true
            }
        );
    }

    // --------------------------------------------------------
    // メイン採点
    // --------------------------------------------------------

    function calculateForwardRollDScore(
        frames,
        phase,
        suppliedMetrics
    ) {

        console.log(
            "forwardRollScore.js Ver" + VERSION
        );

        if (
            !Array.isArray(frames) ||
            frames.length < 5
        ) {

            console.error(
                "台上前転：骨格フレーム不足"
            );

            return null;
        }

        if (
            !phase ||
            !phase.detected
        ) {

            console.error(
                "台上前転：フェーズデータ不足"
            );

            return null;
        }

        // 第3引数がなければ分析側の保存結果を取得
        const metrics =
            suppliedMetrics &&
            suppliedMetrics.success === true
                ? suppliedMetrics
                : getMetricsResult();

        if (!metrics) {

            console.warn(
                "台上前転：特徴量データを取得できませんでした"
            );

        }

        const detected = phase.detected;

        const details = {

            takeOff: evaluateTakeOff(
                detected.takeOff,
                metrics
            ),

            handContact: evaluateHandContact(
                detected.handContact,
                metrics
            ),

            rotation: evaluateRotation(
                detected.rotationStart,
                detected.rotationEnd,
                metrics
            ),

            bodyPass: evaluateBodyPass(
                detected.bodyPass,
                metrics
            ),

            landing: evaluateLanding(
                detected.landing,
                metrics
            )

        };

        const keys = [
            "takeOff",
            "handContact",
            "rotation",
            "bodyPass",
            "landing"
        ];

        let totalScore = 0;
        let judgedCount = 0;
        let unknownCount = 0;

        keys.forEach(function (key) {

            const item = details[key];

            if (Number.isFinite(item.score)) {

                totalScore += item.score;
                judgedCount++;

            } else {

                unknownCount++;

            }

        });

        const isComplete =
            judgedCount === 5;

        const result = {

            skill: "台上前転",

            version: VERSION,

            score: totalScore,

            maxScore: judgedCount * 2,

            fullScore: isComplete
                ? totalScore
                : null,

            judgedCount: judgedCount,

            unknownCount: unknownCount,

            isComplete: isComplete,

            details: details,

            phase: phase,

            metrics: metrics,

            warnings: [

                "AIによる動作評価は暫定的なものです。",

                "検出信頼度は技の出来栄えを示す点数ではありません。",

                "2次元骨格情報だけでは実際の接触・支持力・奥行き方向の動きを確定できません。",

                "両足踏切・両手支持・身体全体の通過・両足着地は教師が動画で確認してください。",

                "判定不能は0点として扱いません。",

                "採点基準の数値は初期設定です。授業動画で検証して調整してください。"

            ]

        };

        console.log(
            "========== 台上前転 採点結果 =========="
        );

        console.log(
            "判定項目:",
            judgedCount,
            "/ 5"
        );

        console.log(
            "判定不能:",
            unknownCount
        );

        console.log(
            "合計点:",
            totalScore,
            "/",
            judgedCount * 2
        );

        console.log(
            "項目別結果:",
            details
        );

        console.log(
            "======================================="
        );

        return result;
    }

    // --------------------------------------------------------
    // 公開
    // --------------------------------------------------------

    window.calculateForwardRollDScore =
        calculateForwardRollDScore;

    window.FORWARD_ROLL_SCORE_VERSION =
        VERSION;

    console.log(
        "forwardRollScore.js Ver" +
        VERSION +
        " 読み込み成功"
    );

})();
