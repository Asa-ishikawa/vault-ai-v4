
// ============================================================
// 跳び箱AI採点システム
// forwardRollMetrics.js Ver1.4
//
// 台上前転専用・動作特徴量分析
//
// 目的
// ・骨格データから5項目の特徴を数値化する
// ・採点は行わない
// ・検出信頼度と技の出来栄えを区別する
//
// 評価対象
// ① 踏切
// ② 着手
// ③ 回転姿勢
// ④ 腰・脚の通過
// ⑤ 着地
//
// Ver1.1 修正点
// ・跳び箱に対するY座標をbox.heightで正規化
// ・stableVaultBoxの高さの有効性を確認
// ・腰の軌道Y座標もbox.heightで正規化
//
// 注意
// ・真横から撮影した2次元映像を前提とする
// ・接触や支持力を確定するものではない
// ・数値は教師による動画確認の補助情報
// ============================================================

(function () {

    "use strict";

    const VERSION = "1.3";

    const CONFIG = {
        MIN_VISIBILITY: 0.35,
        WINDOW_BEFORE: 3,
        WINDOW_AFTER: 3,
        ROUND_DIGITS: 3
    };

    let lastMetricsResult = null;

    // --------------------------------------------------------
    // 基本処理
    // --------------------------------------------------------

    function round(value) {
        if (!Number.isFinite(value)) return null;

        const factor = Math.pow(10, CONFIG.ROUND_DIGITS);

        return Math.round(value * factor) / factor;
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function validNumber(value) {
        return Number.isFinite(value);
    }

    function getLandmark(frame, index) {

        if (
            !frame ||
            !Array.isArray(frame.landmarks)
        ) {
            return null;
        }

        const p = frame.landmarks[index];

        if (
            !p ||
            !validNumber(p.x) ||
            !validNumber(p.y)
        ) {
            return null;
        }

        const visibility = validNumber(p.visibility)
            ? p.visibility
            : 1;

        if (visibility < CONFIG.MIN_VISIBILITY) {
            return null;
        }

        return {
            x: p.x,
            y: p.y,
            visibility: visibility
        };
    }

    function averagePoints(points) {

        const valid = points.filter(Boolean);

        if (valid.length === 0) return null;

        let x = 0;
        let y = 0;
        let visibility = 0;

        valid.forEach(function (p) {
            x += p.x;
            y += p.y;
            visibility += p.visibility;
        });

        return {
            x: x / valid.length,
            y: y / valid.length,
            visibility: visibility / valid.length,
            pointCount: valid.length
        };
    }

    function getBody(frame) {

        return {
            leftShoulder: getLandmark(frame, 11),
            rightShoulder: getLandmark(frame, 12),

            leftElbow: getLandmark(frame, 13),
            rightElbow: getLandmark(frame, 14),

            leftWrist: getLandmark(frame, 15),
            rightWrist: getLandmark(frame, 16),

            leftHip: getLandmark(frame, 23),
            rightHip: getLandmark(frame, 24),

            leftKnee: getLandmark(frame, 25),
            rightKnee: getLandmark(frame, 26),

            leftAnkle: getLandmark(frame, 27),
            rightAnkle: getLandmark(frame, 28),

            shoulder: averagePoints([
                getLandmark(frame, 11),
                getLandmark(frame, 12)
            ]),

            hip: averagePoints([
                getLandmark(frame, 23),
                getLandmark(frame, 24)
            ]),

            knee: averagePoints([
                getLandmark(frame, 25),
                getLandmark(frame, 26)
            ]),

            ankle: averagePoints([
                getLandmark(frame, 27),
                getLandmark(frame, 28)
            ])
        };
    }

    function distance(a, b) {

        if (!a || !b) return null;

        const dx = a.x - b.x;
        const dy = a.y - b.y;

        return Math.sqrt(dx * dx + dy * dy);
    }

    function angle(a, b, c) {

        if (!a || !b || !c) return null;

        const v1 = {
            x: a.x - b.x,
            y: a.y - b.y
        };

        const v2 = {
            x: c.x - b.x,
            y: c.y - b.y
        };

        const dot =
            v1.x * v2.x +
            v1.y * v2.y;

        const length1 = Math.sqrt(
            v1.x * v1.x + v1.y * v1.y
        );

        const length2 = Math.sqrt(
            v2.x * v2.x + v2.y * v2.y
        );

        if (length1 === 0 || length2 === 0) {
            return null;
        }

        const cosine = clamp(
            dot / (length1 * length2),
            -1,
            1
        );

        return Math.acos(cosine) * 180 / Math.PI;
    }

    function getKneeAngles(frame) {

        const left = angle(
            getLandmark(frame, 23),
            getLandmark(frame, 25),
            getLandmark(frame, 27)
        );

        const right = angle(
            getLandmark(frame, 24),
            getLandmark(frame, 26),
            getLandmark(frame, 28)
        );

        return {
            left: round(left),
            right: round(right),
            average: round(averageNumbers([left, right]))
        };
    }

    function averageNumbers(values) {

        const valid = values.filter(validNumber);

        if (valid.length === 0) return null;

        return valid.reduce(function (sum, value) {
            return sum + value;
        }, 0) / valid.length;
    }

    function getTrunkAngle(body) {

        if (!body.shoulder || !body.hip) {
            return null;
        }

        const dx = body.shoulder.x - body.hip.x;
        const dy = body.shoulder.y - body.hip.y;

        return round(
            Math.atan2(dy, dx) * 180 / Math.PI
        );
    }

    // --------------------------------------------------------
    // 跳び箱情報
    // --------------------------------------------------------

    function getBox(frame) {

        if (!frame || !frame.vaultBox) {
            return null;
        }

        const box = frame.vaultBox;

        if (
            !validNumber(box.x) ||
            !validNumber(box.y) ||
            !validNumber(box.width) ||
            !validNumber(box.height) ||
            box.width <= 0 ||
            box.height <= 0
        ) {
            return null;
        }

        return {
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
            right: box.x + box.width,
            bottom: box.y + box.height
        };
    }

    // --------------------------------------------------------
    // 跳び箱を基準にした相対位置
    //
    // X方向：跳び箱の幅で正規化
    // Y方向：跳び箱の高さで正規化
    // --------------------------------------------------------

    function relativeToBox(point, box) {

        if (!point || !box) return null;

        if (
            !validNumber(box.width) ||
            !validNumber(box.height) ||
            box.width <= 0 ||
            box.height <= 0
        ) {
            return null;
        }

        return {
            x: round(
                (point.x - box.x) / box.width
            ),

            y: round(
                (point.y - box.y) / box.height
            )
        };
    }

    function getFrameIndex(event, frames) {

        if (
            !event ||
            event.detected !== true
        ) {
            return null;
        }

        if (
            Number.isInteger(event.index) &&
            event.index >= 0 &&
            event.index < frames.length
        ) {
            return event.index;
        }

        if (Number.isFinite(event.frame)) {

            const found = frames.findIndex(function (f, i) {
                const number = Number.isFinite(f.frame)
                    ? f.frame
                    : i;

                return number === event.frame;
            });

            if (found >= 0) return found;
        }

        return null;
    }

    function getWindow(frames, index) {

        if (!Number.isInteger(index)) return [];

        const start = Math.max(
            0,
            index - CONFIG.WINDOW_BEFORE
        );

        const end = Math.min(
            frames.length - 1,
            index + CONFIG.WINDOW_AFTER
        );

        const result = [];

        for (let i = start; i <= end; i++) {
            result.push({
                index: i,
                frame: frames[i],
                body: getBody(frames[i]),
                box: getBox(frames[i])
            });
        }

        return result;
    }

    function getEventInfo(event, frames) {

        const index = getFrameIndex(event, frames);

        if (index === null) {
            return {
                detected: false,
                index: null,
                frame: null,
                time: null,
                confidence: null
            };
        }

        return {
            detected: true,
            index: index,
            frame: event.frame ?? index,
            time: event.time ?? null,
            confidence: round(event.confidence)
        };
    }

    // --------------------------------------------------------
    // 安定した跳び箱基準位置
    // --------------------------------------------------------

    function getStableBox(phase, frames) {

        const diagnosticBox =
            phase &&
            phase.diagnostics &&
            phase.diagnostics.stableVaultBox;

        if (
            diagnosticBox &&
            validNumber(diagnosticBox.x) &&
            validNumber(diagnosticBox.y) &&
            validNumber(diagnosticBox.width) &&
            validNumber(diagnosticBox.height) &&
            diagnosticBox.width > 0 &&
            diagnosticBox.height > 0
        ) {
            return {
                x: diagnosticBox.x,
                y: diagnosticBox.y,
                width: diagnosticBox.width,
                height: diagnosticBox.height,
                right: diagnosticBox.x + diagnosticBox.width,
                bottom: diagnosticBox.y + diagnosticBox.height
            };
        }

        const boxes = frames
            .map(getBox)
            .filter(Boolean);

        if (boxes.length < 3) return null;

        const average = function (key) {
            return boxes.reduce(function (sum, box) {
                return sum + box[key];
            }, 0) / boxes.length;
        };

        const x = average("x");
        const y = average("y");
        const width = average("width");
        const height = average("height");

        if (
            !validNumber(width) ||
            !validNumber(height) ||
            width <= 0 ||
            height <= 0
        ) {
            return null;
        }

        return {
            x: x,
            y: y,
            width: width,
            height: height,
            right: x + width,
            bottom: y + height
        };
    }

    function summarizeWindow(windowData) {

        if (windowData.length === 0) {
            return {
                frameCount: 0,
                bodyCount: 0
            };
        }

        const bodies = windowData.map(function (item) {
            return item.body;
        });

        return {
            frameCount: windowData.length,

            bodyCount: bodies.filter(function (b) {
                return !!(
                    b.shoulder ||
                    b.hip ||
                    b.knee ||
                    b.ankle
                );
            }).length,

            shoulderCount: bodies.filter(b => !!b.shoulder).length,
            hipCount: bodies.filter(b => !!b.hip).length,
            kneeCount: bodies.filter(b => !!b.knee).length,
            ankleCount: bodies.filter(b => !!b.ankle).length
        };
    }

    // --------------------------------------------------------
    // ① 踏切の特徴
    // --------------------------------------------------------

    function analyzeTakeOff(frames, event, stableBox) {

        const info = getEventInfo(event, frames);

        if (!info.detected) {
            return {
                ...info,
                available: false,
                reason: "踏切候補のフレームがありません"
            };
        }

        const windowData = getWindow(frames, info.index);

        const before = windowData.filter(function (item) {
            return item.index < info.index;
        });

        const after = windowData.filter(function (item) {
            return item.index > info.index;
        });

        const beforeAnkle = before
            .map(item => item.body.ankle)
            .filter(Boolean);

        const afterAnkle = after
            .map(item => item.body.ankle)
            .filter(Boolean);

        const beforeHip = before
            .map(item => item.body.hip)
            .filter(Boolean);

        const afterHip = after
            .map(item => item.body.hip)
            .filter(Boolean);

        const currentBody = getBody(frames[info.index]);

        const currentBox =
            getBox(frames[info.index]) || stableBox;

        const currentLeftAnkle =
            currentBody.leftAnkle;

        const currentRightAnkle =
            currentBody.rightAnkle;

        const footSeparation = distance(
            currentLeftAnkle,
            currentRightAnkle
        );

        const kneeAngles = getKneeAngles(
            frames[info.index]
        );

        function meanY(points) {
            return averageNumbers(
                points.map(point => point.y)
            );
        }

        const ankleRise =
            beforeAnkle.length > 0 &&
            afterAnkle.length > 0
                ? round(
                    meanY(beforeAnkle) -
                    meanY(afterAnkle)
                )
                : null;

        const hipRise =
            beforeHip.length > 0 &&
            afterHip.length > 0
                ? round(
                    meanY(beforeHip) -
                    meanY(afterHip)
                )
                : null;

        return {
            ...info,

            available: true,

            footSeparation: round(footSeparation),

            footSeparationRelativeToBox:
                currentBox && footSeparation !== null
                    ? round(footSeparation / currentBox.width)
                    : null,

            leftAnkle: currentLeftAnkle
                ? {
                    x: round(currentLeftAnkle.x),
                    y: round(currentLeftAnkle.y)
                }
                : null,

            rightAnkle: currentRightAnkle
                ? {
                    x: round(currentRightAnkle.x),
                    y: round(currentRightAnkle.y)
                }
                : null,

            ankleRise: ankleRise,

            hipRise: hipRise,

            kneeAngles: kneeAngles,

            window: summarizeWindow(windowData),

            reason:
                "踏切候補前後の足首・腰の移動量と膝角度を取得しました。両足踏切の確定には動画確認が必要です。"
        };
    }

    // --------------------------------------------------------
    // ② 着手の特徴
    // --------------------------------------------------------

    
    // --------------------------------------------------------
    // ② 着手の特徴
    // Ver1.4修正
    // ・着手候補の前後3フレームを確認
    // ・左右両方の手首が見えるフレームを優先
    // ・着手候補に最も近いフレームを採用
    // ・実際の着手候補フレームは変更しない
    // --------------------------------------------------------

    function analyzeHandContact(frames, event, stableBox) {

        const info = getEventInfo(event, frames);

        if (!info.detected) {
            return {
                ...info,
                available: false,
                reason: "着手候補のフレームがありません"
            };
        }

        const windowData = getWindow(
            frames,
            info.index
        );

        const candidates = [];

        windowData.forEach(function (item) {

            const box = item.box || stableBox;

            if (!box) return;

            const left = item.body.leftWrist;
            const right = item.body.rightWrist;

            const bothVisible = !!(left && right);

            const oneVisible = !!(left || right);

            if (!oneVisible) return;

            const leftRelative = relativeToBox(left, box);
            const rightRelative = relativeToBox(right, box);

            const visibilityScore =
                (
                    (left ? left.visibility : 0) +
                    (right ? right.visibility : 0)
                ) / 2;

            candidates.push({

                index: item.index,

                frame: Number.isFinite(item.frame.frame)
                    ? item.frame.frame
                    : item.index,

                left: left,
                right: right,

                leftRelative: leftRelative,
                rightRelative: rightRelative,

                bothVisible: bothVisible,

                visibilityScore: visibilityScore,

                distanceFromCandidate:
                    Math.abs(item.index - info.index),

                box: box

            });

        });

        if (candidates.length === 0) {

            return {
                ...info,
                available: false,
                bothWristsVisible: false,
                measuredIndex: null,
                measuredFrame: null,
                reason:
                    "着手候補の前後3フレームで手首を取得できませんでした"
            };
        }

        // 左右両方が見えるフレームを優先
        const bothVisibleCandidates = candidates.filter(
            item => item.bothVisible
        );

        const targetCandidates =
            bothVisibleCandidates.length > 0
                ? bothVisibleCandidates
                : candidates;

        // 着手候補に近い順。
        // 同じ距離なら検出信頼度が高い方を優先。
        targetCandidates.sort(function (a, b) {

            if (
                a.distanceFromCandidate !==
                b.distanceFromCandidate
            ) {
                return (
                    a.distanceFromCandidate -
                    b.distanceFromCandidate
                );
            }

            return (
                b.visibilityScore -
                a.visibilityScore
            );

        });

        const selected = targetCandidates[0];

        const left = selected.left;
        const right = selected.right;
        const box = selected.box;

        const leftRelative = selected.leftRelative;
        const rightRelative = selected.rightRelative;

        const wristDistance = distance(left, right);

        let relativeDifference = null;

        if (leftRelative && rightRelative) {

            relativeDifference = round(
                Math.abs(
                    leftRelative.x -
                    rightRelative.x
                )
            );

        }

        return {

            ...info,

            available: true,

            leftWrist: leftRelative,

            rightWrist: rightRelative,

            wristDistance: round(wristDistance),

            wristDistanceRelativeToBox:
                wristDistance !== null
                    ? round(wristDistance / box.width)
                    : null,

            leftRightPositionDifference:
                relativeDifference,

            bothWristsVisible:
                selected.bothVisible,

            // 実際に手首を計測したフレーム
            measuredIndex:
                selected.index,

            measuredFrame:
                selected.frame,

            // 着手候補から何フレーム離れているか
            measurementFrameOffset:
                selected.index - info.index,

            // 採用したフレームの検出信頼度
            measurementVisibility:
                round(selected.visibilityScore),

            // 左右両方が検出できたフレーム数
            bothWristsCandidateCount:
                bothVisibleCandidates.length,

            // 前後の確認範囲
            measurementWindow: {
                startIndex: windowData.length > 0
                    ? windowData[0].index
                    : info.index,

                endIndex: windowData.length > 0
                    ? windowData[windowData.length - 1].index
                    : info.index
            },

            window: summarizeWindow(windowData),

            reason: selected.bothVisible
                ? "着手候補の前後3フレームから左右両方の手首を確認できるフレームを取得しました。実際の接触・支持姿勢は動画で確認してください。"
                : "着手候補の前後3フレームを確認しましたが、左右両方の手首を同時に取得できませんでした。判定を保留します。"

        };
    }

   
    // --------------------------------------------------------
    // ③ 回転姿勢の特徴
    // Ver1.2：回転区間全体の膝角度を分析
    // --------------------------------------------------------

    function analyzeRotation(
        frames,
        startEvent,
        endEvent
    ) {

        const start = getEventInfo(startEvent, frames);
        const end = getEventInfo(endEvent, frames);

        if (!start.detected || !end.detected) {
            return {
                available: false,
                start: start,
                end: end,
                reason: "回転開始または終了の候補がありません"
            };
        }

        if (end.index < start.index) {
            return {
                available: false,
                start: start,
                end: end,
                reason: "回転開始と終了の順序が正しくありません"
            };
        }

        const startFrame = frames[start.index];
        const endFrame = frames[end.index];

        const startBody = getBody(startFrame);
        const endBody = getBody(endFrame);

        const startAngle = getTrunkAngle(startBody);
        const endAngle = getTrunkAngle(endBody);

        let angleChange = null;

        if (
            startAngle !== null &&
            endAngle !== null
        ) {
            angleChange = Math.abs(
                endAngle - startAngle
            );

            if (angleChange > 180) {
                angleChange = 360 - angleChange;
            }

            angleChange = round(angleChange);
        }

        const startShoulderHip = distance(
            startBody.shoulder,
            startBody.hip
        );

        const endShoulderHip = distance(
            endBody.shoulder,
            endBody.hip
        );

        const startHipKnee = distance(
            startBody.hip,
            startBody.knee
        );

        const endHipKnee = distance(
            endBody.hip,
            endBody.knee
        );

        const startKneeAngles =
            getKneeAngles(startFrame);

        const endKneeAngles =
            getKneeAngles(endFrame);

        const trunkAngles = [];

        // 回転区間全体の膝角度を調べる
        const kneeAngleHistory = [];

        let minimumKneeAngle = null;
        let minimumKneeAngleIndex = null;
        let minimumKneeAngleFrame = null;

        let minimumLeftKneeAngle = null;
        let minimumLeftKneeAngleIndex = null;
        let minimumLeftKneeAngleFrame = null;

        let minimumRightKneeAngle = null;
        let minimumRightKneeAngleIndex = null;
        let minimumRightKneeAngleFrame = null;

        let validKneeFrameCount = 0;
        let leftKneeFrameCount = 0;
        let rightKneeFrameCount = 0;

        for (
            let i = start.index;
            i <= end.index;
            i++
        ) {

            const frame = frames[i];
            const body = getBody(frame);

            const trunkAngle = getTrunkAngle(body);

            if (trunkAngle !== null) {
                trunkAngles.push(trunkAngle);
            }

            const kneeAngles = getKneeAngles(frame);

            const averageAngle = kneeAngles.average;

            if (Number.isFinite(averageAngle)) {

                validKneeFrameCount++;

                kneeAngleHistory.push({
                    index: i,
                    frame: Number.isFinite(frame.frame)
                        ? frame.frame
                        : i,
                    average: averageAngle,
                    left: kneeAngles.left,
                    right: kneeAngles.right
                });

                if (
                    minimumKneeAngle === null ||
                    averageAngle < minimumKneeAngle
                ) {
                    minimumKneeAngle = averageAngle;
                    minimumKneeAngleIndex = i;
                    minimumKneeAngleFrame =
                        Number.isFinite(frame.frame)
                            ? frame.frame
                            : i;
                }
            }

            if (Number.isFinite(kneeAngles.left)) {

                leftKneeFrameCount++;

                if (
                    minimumLeftKneeAngle === null ||
                    kneeAngles.left < minimumLeftKneeAngle
                ) {
                    minimumLeftKneeAngle =
                        kneeAngles.left;

                    minimumLeftKneeAngleIndex = i;

                    minimumLeftKneeAngleFrame =
                        Number.isFinite(frame.frame)
                            ? frame.frame
                            : i;
                }
            }

            if (Number.isFinite(kneeAngles.right)) {

                rightKneeFrameCount++;

                if (
                    minimumRightKneeAngle === null ||
                    kneeAngles.right < minimumRightKneeAngle
                ) {
                    minimumRightKneeAngle =
                        kneeAngles.right;

                    minimumRightKneeAngleIndex = i;

                    minimumRightKneeAngleFrame =
                        Number.isFinite(frame.frame)
                            ? frame.frame
                            : i;
                }
            }
        }

        // 最も曲がった瞬間から終了までの伸展量
        const kneeExtensionFromMinimum =
            minimumKneeAngle !== null &&
            endKneeAngles.average !== null
                ? round(
                    endKneeAngles.average -
                    minimumKneeAngle
                )
                : null;

        const leftKneeExtensionFromMinimum =
            minimumLeftKneeAngle !== null &&
            endKneeAngles.left !== null
                ? round(
                    endKneeAngles.left -
                    minimumLeftKneeAngle
                )
                : null;

        const rightKneeExtensionFromMinimum =
            minimumRightKneeAngle !== null &&
            endKneeAngles.right !== null
                ? round(
                    endKneeAngles.right -
                    minimumRightKneeAngle
                )
                : null;

        return {

            available:
                startAngle !== null &&
                endAngle !== null,

            start: start,
            end: end,

            trunkAngleStart: startAngle,

            trunkAngleEnd: endAngle,

            trunkAngleChange: angleChange,

            shoulderHipDistanceStart:
                round(startShoulderHip),

            shoulderHipDistanceEnd:
                round(endShoulderHip),

            hipKneeDistanceStart:
                round(startHipKnee),

            hipKneeDistanceEnd:
                round(endHipKnee),

            // 従来の開始・終了角度を維持
            kneeAnglesStart: startKneeAngles,

            kneeAnglesEnd: endKneeAngles,

            // Ver1.2追加：回転区間全体の膝角度
            minimumKneeAngle:
                round(minimumKneeAngle),

            minimumKneeAngleIndex:
                minimumKneeAngleIndex,

            minimumKneeAngleFrame:
                minimumKneeAngleFrame,

            minimumLeftKneeAngle:
                round(minimumLeftKneeAngle),

            minimumLeftKneeAngleIndex:
                minimumLeftKneeAngleIndex,

            minimumLeftKneeAngleFrame:
                minimumLeftKneeAngleFrame,

            minimumRightKneeAngle:
                round(minimumRightKneeAngle),

            minimumRightKneeAngleIndex:
                minimumRightKneeAngleIndex,

            minimumRightKneeAngleFrame:
                minimumRightKneeAngleFrame,

            kneeExtensionFromMinimum:
                kneeExtensionFromMinimum,

            leftKneeExtensionFromMinimum:
                leftKneeExtensionFromMinimum,

            rightKneeExtensionFromMinimum:
                rightKneeExtensionFromMinimum,

            validKneeFrameCount:
                validKneeFrameCount,

            leftKneeFrameCount:
                leftKneeFrameCount,

            rightKneeFrameCount:
                rightKneeFrameCount,

            kneeAngleHistory:
                kneeAngleHistory,

            measuredFrameCount:
                trunkAngles.length,

            reason:
                "回転区間全体の体幹角度と膝角度を取得しました。最も膝が曲がった瞬間と、その後の伸展量を記録しています。"
        };
    }


    // --------------------------------------------------------
    // 回転区間の全体診断
    // Ver1.3追加：着手から着地までの体幹角度・膝角度履歴
    // ※動作検出・採点には使用しない
    // --------------------------------------------------------

    function analyzeRotationTrace(frames, phase) {

        const detected = phase && phase.detected
            ? phase.detected
            : {};

        const hand = getEventInfo(
            detected.handContact,
            frames
        );

        if (!hand.detected) {
            return {
                available: false,
                reason: "着手フレームが取得できません"
            };
        }

        const landing = getEventInfo(
            detected.landing,
            frames
        );

        const startIndex = hand.index;

        const endIndex = landing.detected
            ? landing.index
            : frames.length - 1;

        if (endIndex < startIndex) {
            return {
                available: false,
                reason: "診断区間の順序が正しくありません"
            };
        }

        const baseBody = getBody(frames[startIndex]);
        const baseAngle = getTrunkAngle(baseBody);

        const history = [];

        for (let i = startIndex; i <= endIndex; i++) {

            const frame = frames[i];
            const body = getBody(frame);

            const trunkAngle = getTrunkAngle(body);
            const kneeAngles = getKneeAngles(frame);

            let angleChange = null;

            if (
                baseAngle !== null &&
                trunkAngle !== null
            ) {
                let difference = Math.abs(
                    trunkAngle - baseAngle
                );

                if (difference > 180) {
                    difference = 360 - difference;
                }

                angleChange = round(difference);
            }

            history.push({
                index: i,

                frame: Number.isFinite(frame.frame)
                    ? frame.frame
                    : i,

                trunkAngle: trunkAngle,

                trunkAngleChange: angleChange,

                kneeAverage: kneeAngles.average,

                leftKnee: kneeAngles.left,

                rightKnee: kneeAngles.right
            });
        }

        return {
            available: true,

            startIndex: startIndex,
            endIndex: endIndex,

            startFrame: hand.frame,

            endFrame: landing.detected
                ? landing.frame
                : endIndex,

            endReason: landing.detected
                ? "着地候補まで"
                : "動画の最終フレームまで",

            baseTrunkAngle: baseAngle,

            history: history
        };
    }


    // --------------------------------------------------------
    // ④ 腰・脚の通過の特徴
    // --------------------------------------------------------

    function analyzeBodyPass(
        frames,
        event,
        stableBox
    ) {

        const info = getEventInfo(event, frames);

        if (!info.detected) {
            return {
                ...info,
                available: false,
                reason: "腰・脚の通過候補がありません"
            };
        }

        const frame = frames[info.index];
        const body = getBody(frame);
        const box = getBox(frame) || stableBox;

        if (!box) {
            return {
                ...info,
                available: false,
                reason: "跳び箱の基準位置がありません"
            };
        }

        const hip = relativeToBox(body.hip, box);
        const knee = relativeToBox(body.knee, box);
        const ankle = relativeToBox(body.ankle, box);

        const leftKnee = relativeToBox(
            body.leftKnee,
            box
        );

        const rightKnee = relativeToBox(
            body.rightKnee,
            box
        );

        const leftAnkle = relativeToBox(
            body.leftAnkle,
            box
        );

        const rightAnkle = relativeToBox(
            body.rightAnkle,
            box
        );

        const kneeAngle = getKneeAngles(frame);

        const windowData = getWindow(
            frames,
            info.index
        );

        const hipTrajectory = windowData
            .filter(item => !!item.body.hip)
            .map(function (item) {
                return {
                    index: item.index,

                    x: round(
                        (item.body.hip.x - box.x) /
                        box.width
                    ),

                    // Ver1.1 修正：Y方向はbox.heightで正規化
                    y: round(
                        (item.body.hip.y - box.y) /
                        box.height
                    )
                };
            });

        return {
            ...info,

            available: !!body.hip,

            hipRelativeToBox: hip,

            kneeRelativeToBox: knee,

            ankleRelativeToBox: ankle,

            leftKneeRelativeToBox: leftKnee,

            rightKneeRelativeToBox: rightKnee,

            leftAnkleRelativeToBox: leftAnkle,

            rightAnkleRelativeToBox: rightAnkle,

            kneeAngles: kneeAngle,

            hipTrajectory: hipTrajectory,

            window: summarizeWindow(windowData),

            reason:
                "腰・膝・足首の跳び箱に対する相対位置を取得しました。身体全体の通過ができているかは動画で確認してください。"
        };
    }

    // --------------------------------------------------------
    // ⑤ 着地の特徴
    // --------------------------------------------------------

    function analyzeLanding(frames, event) {

        const info = getEventInfo(event, frames);

        if (!info.detected) {
            return {
                ...info,
                available: false,
                reason: "着地候補のフレームがありません"
            };
        }

        const frame = frames[info.index];
        const body = getBody(frame);

        const windowData = getWindow(
            frames,
            info.index
        );

        const before = windowData.filter(function (item) {
            return item.index < info.index;
        });

        const after = windowData.filter(function (item) {
            return item.index > info.index;
        });

        const beforeAnkle = before
            .map(item => item.body.ankle)
            .filter(Boolean);

        const afterAnkle = after
            .map(item => item.body.ankle)
            .filter(Boolean);

        const beforeHip = before
            .map(item => item.body.hip)
            .filter(Boolean);

        const afterHip = after
            .map(item => item.body.hip)
            .filter(Boolean);

        function meanY(points) {
            return averageNumbers(
                points.map(point => point.y)
            );
        }

        const ankleMovement =
            beforeAnkle.length > 0 &&
            afterAnkle.length > 0
                ? round(
                    Math.abs(
                        meanY(afterAnkle) -
                        meanY(beforeAnkle)
                    )
                )
                : null;

        const hipMovement =
            beforeHip.length > 0 &&
            afterHip.length > 0
                ? round(
                    Math.abs(
                        meanY(afterHip) -
                        meanY(beforeHip)
                    )
                )
                : null;

        const ankleSeparation = distance(
            body.leftAnkle,
            body.rightAnkle
        );

        return {
            ...info,

            available: !!body.ankle,

            leftAnkle: body.leftAnkle
                ? {
                    x: round(body.leftAnkle.x),
                    y: round(body.leftAnkle.y)
                }
                : null,

            rightAnkle: body.rightAnkle
                ? {
                    x: round(body.rightAnkle.x),
                    y: round(body.rightAnkle.y)
                }
                : null,

            bothAnklesVisible: !!(
                body.leftAnkle &&
                body.rightAnkle
            ),

            ankleSeparation: round(ankleSeparation),

            ankleMovementAfterCandidate: ankleMovement,

            hipMovementAfterCandidate: hipMovement,

            trunkAngle: getTrunkAngle(body),

            kneeAngles: getKneeAngles(frame),

            window: summarizeWindow(windowData),

            reason:
                "着地候補前後の足首・腰の位置変化を取得しました。接地と着地後の安定性は動画で確認してください。"
        };
    }

    // --------------------------------------------------------
    // メイン分析
    // --------------------------------------------------------

    function analyzeForwardRollMetrics(frames, phase) {

        if (
            !Array.isArray(frames) ||
            frames.length < 5
        ) {
            lastMetricsResult = {
                success: false,
                version: VERSION,
                message: "骨格フレームが不足しています",
                metrics: {},
                warnings: [
                    "5フレーム以上の骨格データが必要です"
                ]
            };

            return lastMetricsResult;
        }

        if (
            !phase ||
            !phase.detected
        ) {
            lastMetricsResult = {
                success: false,
                version: VERSION,
                message: "台上前転のフェーズデータがありません",
                metrics: {},
                warnings: [
                    "detectForwardRollPhasesの結果を渡してください"
                ]
            };

            return lastMetricsResult;
        }

        const detected = phase.detected;

        const stableBox = getStableBox(
            phase,
            frames
        );

        const metrics = {

            takeOff: analyzeTakeOff(
                frames,
                detected.takeOff,
                stableBox
            ),

            handContact: analyzeHandContact(
                frames,
                detected.handContact,
                stableBox
            ),

            rotation: analyzeRotation(
                frames,
                detected.rotationStart,
                detected.rotationEnd
            ),

            bodyPass: analyzeBodyPass(
                frames,
                detected.bodyPass,
                stableBox
            ),

            landing: analyzeLanding(
                frames,
                detected.landing
            )

        };

                // Ver1.3追加：着手から着地までの全体診断
        // 採点・動作検出には使用しない
        const rotationTrace = analyzeRotationTrace(
            frames,
            phase
        );

        const availableCount = Object.keys(metrics)
            .filter(function (key) {
                return metrics[key].available === true;
            })
            .length;

        const warnings = [

            "この分析は骨格位置から算出した2次元の特徴量です。",

            "実際の接触、支持力、奥行き方向の動きは確定できません。",

            "特徴量の数値だけで技の出来栄えを自動確定しないでください。",

            "採点には教師による動画確認が必要です。"

        ];

        if (!stableBox) {
            warnings.push(
                "跳び箱の基準位置を取得できませんでした。一部の相対位置は算出できません。"
            );
        }

        lastMetricsResult = {

            success: true,

            version: VERSION,

            skill: "台上前転",

            frameCount: frames.length,

            availableCount: availableCount,

            totalItems: 5,

            stableVaultBox: stableBox
                ? {
                    x: round(stableBox.x),
                    y: round(stableBox.y),
                    width: round(stableBox.width),
                    height: round(stableBox.height)
                }
                : null,

            metrics: metrics,
            rotationTrace: rotationTrace,
            warnings: warnings

        };

        console.log(
            "========== 台上前転 特徴量分析 =========="
        );

        console.log(
            "forwardRollMetrics.js Ver" + VERSION
        );

        console.log(
            "特徴量取得項目:",
            availableCount,
            "/ 5"
        );

        console.log(
            "分析結果:",
            lastMetricsResult
        );

        console.log(
            "=========================================="
        );

        return lastMetricsResult;
    }

    // --------------------------------------------------------
    // 初期化・結果取得
    // --------------------------------------------------------

    function clearForwardRollMetrics() {
        lastMetricsResult = null;
    }

    function getLastForwardRollMetricsResult() {
        return lastMetricsResult;
    }

    // --------------------------------------------------------
    // 外部公開
    // --------------------------------------------------------

    window.analyzeForwardRollMetrics =
        analyzeForwardRollMetrics;

    window.clearForwardRollMetrics =
        clearForwardRollMetrics;

    window.getLastForwardRollMetricsResult =
        getLastForwardRollMetricsResult;

    window.FORWARD_ROLL_METRICS_VERSION =
        VERSION;

    console.log(
        "forwardRollMetrics.js Ver" +
        VERSION +
        " 読み込み成功"
    );

})();
