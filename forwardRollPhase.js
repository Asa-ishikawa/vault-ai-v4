
/* =========================================================
   forwardRollPhase.js Ver2.3
   台上前転専用・動作フェーズ検出

   Ver2.1 変更点
   ・Ver1.9の既存機能を維持
   ・ロイター板の画像検出は使用しない
   ・開脚跳びphase.jsの踏切検出の考え方を応用
   ・足首の上下動を重視（重み5）
   ・腰の上下動を評価（重み2）
   ・画面左から右への移動を評価
   ・左右の足首を個別に確認
   ・着手候補に依存せず踏切を探索
   ・踏切候補の診断情報を保存
   ・着手、回転、身体通過、着地機能を維持
========================================================= */

(function () {
    "use strict";

    const VERSION = "2.3";

    let lastForwardRollPhaseResult = null;

    const CONFIG = {
        MIN_FRAMES: 12,
        MIN_VISIBILITY: 0.35,
        SMOOTH_WINDOW: 2,

        HAND_TOP_MARGIN_X: 0.35,
        HAND_TOP_MARGIN_Y: 0.25,
        HAND_CORNER_MARGIN_Y: 0.45,
        HAND_SIDE_MARGIN_X: 0.30,
        HAND_SIDE_MARGIN_Y: 0.25,
        HAND_CONTINUITY_WINDOW: 2,
        MIN_HAND_CONFIDENCE: 0.35,

        BODY_PASS_MARGIN_X: 0.80,
        BODY_PASS_MAX_RELATIVE_X: 2.10,
        BODY_PASS_MARGIN_Y: 0.75,
        BODY_PASS_MIN_SCORE: 0.40,
        BODY_PASS_AFTER_ROTATION: 1,

        BOX_MIN_DETECTIONS: 3,
        BOX_WIDTH_PERCENTILE: 0.75,
        BOX_MAX_INTERPOLATION_GAP: 18,
        BOX_MAX_EDGE_GAP: 3,

        // 踏切検出
        TAKEOFF_SEARCH_RATE: 0.82,
        TAKEOFF_LOOKBACK: 2,
        TAKEOFF_LOOKAHEAD: 2,

        TAKEOFF_ANKLE_WEIGHT: 5,
        TAKEOFF_HIP_WEIGHT: 2,
        TAKEOFF_FORWARD_WEIGHT: 1.5,

        TAKEOFF_MIN_FORWARD: 0.0003,
        TAKEOFF_MIN_MOVEMENT: 0.001,
        TAKEOFF_MIN_RISE: 0.0005
    };

    // -----------------------------------------------------
    // 基本データ取得
    // -----------------------------------------------------

    function getLandmark(frame, index) {
        if (!frame || !Array.isArray(frame.landmarks)) {
            return null;
        }

        const point = frame.landmarks[index];

        if (
            !point ||
            !Number.isFinite(point.x) ||
            !Number.isFinite(point.y)
        ) {
            return null;
        }

        const visibility = Number.isFinite(point.visibility)
            ? point.visibility
            : 1;

        if (visibility < CONFIG.MIN_VISIBILITY) {
            return null;
        }

        return {
            x: point.x,
            y: point.y,
            visibility: visibility
        };
    }

    function averagePoints(points) {
        const valid = points.filter(Boolean);

        if (valid.length === 0) return null;

        const total = valid.reduce(function (sum, p) {
            sum.x += p.x;
            sum.y += p.y;
            sum.visibility += p.visibility;
            return sum;
        }, {
            x: 0,
            y: 0,
            visibility: 0
        });

        return {
            x: total.x / valid.length,
            y: total.y / valid.length,
            visibility: total.visibility / valid.length
        };
    }

    function getHip(frame) {
        return averagePoints([
            getLandmark(frame, 23),
            getLandmark(frame, 24)
        ]);
    }

    function getShoulder(frame) {
        return averagePoints([
            getLandmark(frame, 11),
            getLandmark(frame, 12)
        ]);
    }

    function getKnee(frame) {
        return averagePoints([
            getLandmark(frame, 25),
            getLandmark(frame, 26)
        ]);
    }

    function getAnkle(frame) {
        return averagePoints([
            getLandmark(frame, 27),
            getLandmark(frame, 28)
        ]);
    }

    function getVaultBox(frame) {
        if (!frame || !frame.vaultBox) return null;

        const box = frame.vaultBox;

        if (
            !Number.isFinite(box.x) ||
            !Number.isFinite(box.y) ||
            !Number.isFinite(box.width) ||
            !Number.isFinite(box.height) ||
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

    function getFrameNumber(frame, index) {
        return frame && Number.isFinite(frame.frame)
            ? frame.frame
            : index;
    }

    function getTime(frame) {
        return frame && Number.isFinite(frame.time)
            ? frame.time
            : null;
    }

    function round(value) {
        if (!Number.isFinite(value)) return 0;
        return Math.round(value * 1000) / 1000;
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function median(values) {
        const valid = values
            .filter(Number.isFinite)
            .slice()
            .sort(function (a, b) {
                return a - b;
            });

        if (valid.length === 0) return null;

        const middle = Math.floor(valid.length / 2);

        if (valid.length % 2 === 0) {
            return (
                valid[middle - 1] +
                valid[middle]
            ) / 2;
        }

        return valid[middle];
    }

    function percentile(values, rate) {
        const valid = values
            .filter(Number.isFinite)
            .slice()
            .sort(function (a, b) {
                return a - b;
            });

        if (valid.length === 0) return null;

        const position = (valid.length - 1) * rate;
        const lower = Math.floor(position);
        const upper = Math.ceil(position);

        if (lower === upper) return valid[lower];

        const weight = position - lower;

        return (
            valid[lower] * (1 - weight) +
            valid[upper] * weight
        );
    }

    function missingEvent(reason) {
        return {
            detected: false,
            frame: null,
            index: null,
            time: null,
            confidence: 0,
            reason: reason
        };
    }

    function makeEvent(frames, index, confidence, reason) {
        if (
            !Number.isInteger(index) ||
            index < 0 ||
            index >= frames.length
        ) {
            return missingEvent(reason);
        }

        return {
            detected: true,
            frame: getFrameNumber(frames[index], index),
            index: index,
            time: getTime(frames[index]),
            confidence: round(confidence),
            reason: reason
        };
    }

    // -----------------------------------------------------
    // 跳び箱の基準位置を安定化
    // -----------------------------------------------------

    function buildStableVaultBox(features) {
        const boxes = features
            .map(f => f.box)
            .filter(Boolean);

        if (boxes.length < CONFIG.BOX_MIN_DETECTIONS) {
            return {
                detected: false,
                reason: "跳び箱の検出フレームが不足しています",
                detectionCount: boxes.length
            };
        }

        const centersX = boxes.map(
            box => box.x + box.width / 2
        );

        const centersY = boxes.map(
            box => box.y + box.height / 2
        );

        const centerX = median(centersX);
        const centerY = median(centersY);

        const widths = boxes.map(box => box.width);
        const heights = boxes.map(box => box.height);

        const stableWidth = percentile(
            widths,
            CONFIG.BOX_WIDTH_PERCENTILE
        );

        const stableHeight = median(heights);

        if (
            !Number.isFinite(centerX) ||
            !Number.isFinite(centerY) ||
            !Number.isFinite(stableWidth) ||
            !Number.isFinite(stableHeight) ||
            stableWidth <= 0 ||
            stableHeight <= 0
        ) {
            return {
                detected: false,
                reason: "跳び箱の基準位置を計算できません",
                detectionCount: boxes.length
            };
        }

        const stableBox = {
            x: centerX - stableWidth / 2,
            y: centerY - stableHeight / 2,
            width: stableWidth,
            height: stableHeight,
            right: centerX + stableWidth / 2,
            bottom: centerY + stableHeight / 2,
            centerX: centerX,
            centerY: centerY
        };

        return {
            detected: true,
            box: stableBox,
            detectionCount: boxes.length,
            centerX: round(centerX),
            centerY: round(centerY),
            width: round(stableWidth),
            height: round(stableHeight),
            widthValues: widths.map(round),
            centerXValues: centersX.map(round)
        };
    }

    // -----------------------------------------------------
    // 跳び箱位置の補間
    // -----------------------------------------------------

    function cloneBox(box) {
        return {
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
            right: box.x + box.width,
            bottom: box.y + box.height
        };
    }

    function interpolateBox(boxA, boxB, ratio) {
        const x = boxA.x + (boxB.x - boxA.x) * ratio;
        const y = boxA.y + (boxB.y - boxA.y) * ratio;
        const width = boxA.width +
            (boxB.width - boxA.width) * ratio;
        const height = boxA.height +
            (boxB.height - boxA.height) * ratio;

        return {
            x: x,
            y: y,
            width: width,
            height: height,
            right: x + width,
            bottom: y + height
        };
    }

    function buildInterpolatedVaultBoxes(features) {
        const detected = [];

        features.forEach(function (feature, index) {
            if (feature.box) {
                detected.push({
                    index: index,
                    box: cloneBox(feature.box)
                });

                feature.boxEstimated = false;
            } else {
                feature.boxEstimated = false;
            }
        });

        let interpolatedCount = 0;
        let maximumGap = 0;

        if (detected.length === 0) {
            return {
                interpolatedCount: 0,
                maximumGap: 0,
                detectedCount: 0
            };
        }

        for (let i = 0; i < features.length; i++) {
            if (features[i].box) continue;

            let previous = null;
            let next = null;

            for (let j = detected.length - 1; j >= 0; j--) {
                if (detected[j].index < i) {
                    previous = detected[j];
                    break;
                }
            }

            for (let j = 0; j < detected.length; j++) {
                if (detected[j].index > i) {
                    next = detected[j];
                    break;
                }
            }

            if (previous && next) {
                const gap = next.index - previous.index - 1;
                maximumGap = Math.max(maximumGap, gap);

                if (gap <= CONFIG.BOX_MAX_INTERPOLATION_GAP) {
                    const ratio =
                        (i - previous.index) /
                        (next.index - previous.index);

                    features[i].box = interpolateBox(
                        previous.box,
                        next.box,
                        ratio
                    );

                    features[i].boxEstimated = true;
                    interpolatedCount++;
                }

                continue;
            }

            const nearest = previous || next;

            if (nearest) {
                const gap = Math.abs(i - nearest.index);
                maximumGap = Math.max(maximumGap, gap);

                if (gap <= CONFIG.BOX_MAX_EDGE_GAP) {
                    features[i].box = cloneBox(nearest.box);
                    features[i].boxEstimated = true;
                    interpolatedCount++;
                }
            }
        }

        return {
            interpolatedCount: interpolatedCount,
            maximumGap: maximumGap,
            detectedCount: detected.length
        };
    }

    // -----------------------------------------------------
    // 手首の取得
    // -----------------------------------------------------

    function getWristCandidates(frame) {
        return [
            {
                side: "left",
                point: getLandmark(frame, 15)
            },
            {
                side: "right",
                point: getLandmark(frame, 16)
            }
        ].filter(item => !!item.point);
    }

    // -----------------------------------------------------
    // 着手位置の評価
    // -----------------------------------------------------

    function evaluateHandPosition(wrist, box) {
        if (!wrist || !box) return null;

        const relativeX = (wrist.x - box.x) / box.width;
        const relativeY = (wrist.y - box.y) / box.height;

        const topDistance =
            Math.abs(wrist.y - box.y) / box.height;

        const withinTopX =
            relativeX >= -CONFIG.HAND_TOP_MARGIN_X &&
            relativeX <= 1 + CONFIG.HAND_TOP_MARGIN_X;

        const nearTop =
            withinTopX &&
            topDistance <= CONFIG.HAND_TOP_MARGIN_Y;

        const cornerVerticalDistance =
            Math.abs(wrist.y - box.y) / box.height;

        const nearCorner =
            withinTopX &&
            cornerVerticalDistance <=
                CONFIG.HAND_CORNER_MARGIN_Y;

        const horizontalDistance = Math.min(
            Math.abs(wrist.x - box.x),
            Math.abs(wrist.x - box.right)
        ) / box.width;

        const withinSideY =
            wrist.y >=
                box.y - box.height * CONFIG.HAND_SIDE_MARGIN_Y &&
            wrist.y <=
                box.bottom + box.height * CONFIG.HAND_SIDE_MARGIN_Y;

        const nearSide =
            horizontalDistance <= CONFIG.HAND_SIDE_MARGIN_X &&
            withinSideY;

        if (!nearTop && !nearCorner && !nearSide) {
            return null;
        }

        const topScore = nearTop
            ? 1 - topDistance / CONFIG.HAND_TOP_MARGIN_Y
            : 0;

        const cornerScore = nearCorner
            ? 1 - cornerVerticalDistance /
                CONFIG.HAND_CORNER_MARGIN_Y
            : 0;

        const sideScore = nearSide
            ? 1 - horizontalDistance /
                CONFIG.HAND_SIDE_MARGIN_X
            : 0;

        const positionScore = Math.max(
            topScore,
            cornerScore,
            sideScore
        );

        let type = "角付近";

        if (nearTop && (nearCorner || nearSide)) {
            type = "上面・手前側の角付近";
        } else if (nearTop) {
            type = "上面付近";
        } else if (nearSide) {
            type = "側面境界付近";
        }

        return {
            type: type,
            score: clamp(positionScore, 0, 1),
            relativeX: round(relativeX),
            relativeY: round(relativeY),
            topDistance: round(topDistance),
            cornerVerticalDistance:
                round(cornerVerticalDistance),
            sideDistance: round(horizontalDistance),
            nearTop: nearTop,
            nearCorner: nearCorner,
            nearSide: nearSide
        };
    }

    // -----------------------------------------------------
    // 骨格特徴量
    // -----------------------------------------------------

    function buildFeatures(frames) {
        return frames.map(function (frame, index) {
            const hip = getHip(frame);
            const shoulder = getShoulder(frame);
            const knee = getKnee(frame);

            const leftAnkle = getLandmark(frame, 27);
            const rightAnkle = getLandmark(frame, 28);
            const ankle = averagePoints([
                leftAnkle,
                rightAnkle
            ]);

            const box = getVaultBox(frame);

            let trunkAngle = null;

            if (hip && shoulder) {
                const dx = shoulder.x - hip.x;
                const dy = shoulder.y - hip.y;

                trunkAngle =
                    Math.atan2(dy, dx) * 180 / Math.PI;
            }

            const wrists = getWristCandidates(frame);
            const handCandidates = [];

            wrists.forEach(function (item) {
                if (!box) return;

                const position = evaluateHandPosition(
                    item.point,
                    box
                );

                if (!position) return;

                handCandidates.push({
                    side: item.side,
                    point: item.point,
                    position: position,
                    visibility: item.point.visibility
                });
            });

            return {
                index: index,
                frame: frame,
                hip: hip,
                shoulder: shoulder,
                knee: knee,
                ankle: ankle,

                // Ver1.9：左右の足首を個別に保持
                leftAnkle: leftAnkle,
                rightAnkle: rightAnkle,

                box: box,
                boxEstimated: false,
                trunkAngle: trunkAngle,
                handCandidates: handCandidates
            };
        });
    }

    // -----------------------------------------------------
    // 平滑化
    // -----------------------------------------------------

    function smoothValues(values, windowSize) {
        return values.map(function (_, index) {
            if (!Number.isFinite(values[index])) {
                return null;
            }

            const start = Math.max(0, index - windowSize);
            const end = Math.min(
                values.length - 1,
                index + windowSize
            );

            const selected = values
                .slice(start, end + 1)
                .filter(Number.isFinite);

            if (selected.length === 0) return null;

            return selected.reduce(
                (a, b) => a + b,
                0
            ) / selected.length;
        });
    }

    function getVelocityIfAvailable(values, index) {
        if (index <= 0 || index >= values.length - 1) {
            return null;
        }

        const before = values[index - 1];
        const after = values[index + 1];

        if (
            !Number.isFinite(before) ||
            !Number.isFinite(after)
        ) {
            return null;
        }

        return (after - before) / 2;
    }

    function getSegmentVelocity(values, start, end) {
        if (
            start < 0 ||
            end >= values.length ||
            end <= start
        ) {
            return null;
        }

        const first = values[start];
        const last = values[end];

        if (
            !Number.isFinite(first) ||
            !Number.isFinite(last)
        ) {
            return null;
        }

        return (last - first) / (end - start);
    }

    // -----------------------------------------------------
    // 踏切検出 Ver1.9
    //
    // 開脚跳びphase.jsの考え方を応用
    //
    // 足首の動き × 5
    // 腰の動き × 2
    // 前方移動を補助評価
    //
    // yは下方向がプラス
    // xは右方向がプラス
    // -----------------------------------------------------

    function detectTakeOff(
        features,
        hipValues,
        kneeValues,
        ankleValues,
        leftAnkleValues,
        rightAnkleValues,
        hipXValues
    ) {
        const searchStart = CONFIG.TAKEOFF_LOOKBACK;

        const searchEnd = Math.min(
            features.length - CONFIG.TAKEOFF_LOOKAHEAD - 1,
            Math.floor(
                features.length * CONFIG.TAKEOFF_SEARCH_RATE
            )
        );

        const candidateDiagnostics = [];
        const eligibleCandidates = [];

        // y座標は下方向がプラス
        // したがって、沈み込みはプラス、上昇はマイナス
        const VELOCITY_THRESHOLD = 0.00015;

        for (let i = searchStart; i <= searchEnd; i++) {
            const previous = i - 1;

            const ankleMove =
                Number.isFinite(ankleValues[i]) &&
                Number.isFinite(ankleValues[previous])
                    ? Math.abs(ankleValues[i] - ankleValues[previous])
                    : null;

            const hipMove =
                Number.isFinite(hipValues[i]) &&
                Number.isFinite(hipValues[previous])
                    ? Math.abs(hipValues[i] - hipValues[previous])
                    : null;

            const forwardMove =
                Number.isFinite(hipXValues[i]) &&
                Number.isFinite(hipXValues[previous])
                    ? hipXValues[i] - hipXValues[previous]
                    : null;

            // 踏切後2フレームの上昇量
            const leftRise =
                Number.isFinite(leftAnkleValues[i]) &&
                Number.isFinite(leftAnkleValues[i + 2])
                    ? leftAnkleValues[i] - leftAnkleValues[i + 2]
                    : null;

            const rightRise =
                Number.isFinite(rightAnkleValues[i]) &&
                Number.isFinite(rightAnkleValues[i + 2])
                    ? rightAnkleValues[i] - rightAnkleValues[i + 2]
                    : null;

            const hipRise =
                Number.isFinite(hipValues[i]) &&
                Number.isFinite(hipValues[i + 2])
                    ? hipValues[i] - hipValues[i + 2]
                    : null;

            // 踏切前2フレームの平均速度
            const leftPreVelocity =
                getSegmentVelocity(
                    leftAnkleValues,
                    i - 2,
                    i
                );

            const rightPreVelocity =
                getSegmentVelocity(
                    rightAnkleValues,
                    i - 2,
                    i
                );

            const hipPreVelocity =
                getSegmentVelocity(
                    hipValues,
                    i - 2,
                    i
                );

            // 踏切後2フレームの平均速度
            const leftPostVelocity =
                getSegmentVelocity(
                    leftAnkleValues,
                    i,
                    i + 2
                );

            const rightPostVelocity =
                getSegmentVelocity(
                    rightAnkleValues,
                    i,
                    i + 2
                );

            const hipPostVelocity =
                getSegmentVelocity(
                    hipValues,
                    i,
                    i + 2
                );

            // 踏切後の上昇判定
            const leftRising =
                Number.isFinite(leftRise) &&
                leftRise >= CONFIG.TAKEOFF_MIN_RISE;

            const rightRising =
                Number.isFinite(rightRise) &&
                rightRise >= CONFIG.TAKEOFF_MIN_RISE;

            const hipRising =
                Number.isFinite(hipRise) &&
                hipRise >= CONFIG.TAKEOFF_MIN_RISE;

            // 踏切前の沈み込み判定
            const leftSinking =
                Number.isFinite(leftPreVelocity) &&
                leftPreVelocity >= VELOCITY_THRESHOLD;

            const rightSinking =
                Number.isFinite(rightPreVelocity) &&
                rightPreVelocity >= VELOCITY_THRESHOLD;

            const hipSinking =
                Number.isFinite(hipPreVelocity) &&
                hipPreVelocity >= VELOCITY_THRESHOLD;

            // 踏切後の上昇速度判定
            const leftPostRising =
                Number.isFinite(leftPostVelocity) &&
                leftPostVelocity <= -VELOCITY_THRESHOLD;

            const rightPostRising =
                Number.isFinite(rightPostVelocity) &&
                rightPostVelocity <= -VELOCITY_THRESHOLD;

            const hipPostRising =
                Number.isFinite(hipPostVelocity) &&
                hipPostVelocity <= -VELOCITY_THRESHOLD;

            const risingCount = [
                leftRising,
                rightRising,
                hipRising
            ].filter(Boolean).length;

            const sinkingCount = [
                leftSinking,
                rightSinking,
                hipSinking
            ].filter(Boolean).length;

            const postRisingCount = [
                leftPostRising,
                rightPostRising,
                hipPostRising
            ].filter(Boolean).length;

            // 沈み込みから上昇への切り替わり
            const transitionDetected =
                sinkingCount >= 1 &&
                postRisingCount >= 1;

            // 足首・腰・前方移動の基本スコア
            const ankleScore =
                Number.isFinite(ankleMove)
                    ? ankleMove * CONFIG.TAKEOFF_ANKLE_WEIGHT
                    : 0;

            const hipScore =
                Number.isFinite(hipMove)
                    ? hipMove * CONFIG.TAKEOFF_HIP_WEIGHT
                    : 0;

            const forwardScore =
                Number.isFinite(forwardMove)
                    ? Math.max(0, forwardMove) *
                        CONFIG.TAKEOFF_FORWARD_WEIGHT
                    : 0;

            const movementScore =
                ankleScore + hipScore + forwardScore;

            // 上昇・切り替わりを加点
            const candidateScore =
                movementScore +
                (leftRising ? 0.012 : 0) +
                (rightRising ? 0.012 : 0) +
                (hipRising ? 0.016 : 0) +
                (transitionDetected ? 0.025 : 0);

            const forwardDetected =
                Number.isFinite(forwardMove) &&
                forwardMove >= CONFIG.TAKEOFF_MIN_FORWARD;

            // 両足の上昇、または片足＋腰の上昇
            const risingEvidence =
                (leftRising && rightRising) ||
                (leftRising && hipRising) ||
                (rightRising && hipRising);

            const movementDetected =
                movementScore >= CONFIG.TAKEOFF_MIN_MOVEMENT;

            // 沈み込みから上昇への切り替わりを重視
            const eligible =
                forwardDetected &&
                transitionDetected &&
                movementDetected;

            const diagnostic = {
                index: i,
                frame: getFrameNumber(features[i].frame, i),

                ankleMove: round(ankleMove),
                hipMove: round(hipMove),
                forwardMove: round(forwardMove),

                leftRise: round(leftRise),
                rightRise: round(rightRise),
                hipRise: round(hipRise),

                leftPreVelocity: round(leftPreVelocity),
                rightPreVelocity: round(rightPreVelocity),
                hipPreVelocity: round(hipPreVelocity),

                leftPostVelocity: round(leftPostVelocity),
                rightPostVelocity: round(rightPostVelocity),
                hipPostVelocity: round(hipPostVelocity),

                leftSinking,
                rightSinking,
                hipSinking,

                leftRising,
                rightRising,
                hipRising,

                leftPostRising,
                rightPostRising,
                hipPostRising,

                sinkingCount,
                risingCount,
                postRisingCount,

                transitionDetected,
                risingEvidence,

                ankleScore: round(ankleScore),
                hipScore: round(hipScore),
                forwardScore: round(forwardScore),

                movementScore: round(movementScore),
                candidateScore: round(candidateScore),

                forwardDetected,
                eligible
            };

            candidateDiagnostics.push(diagnostic);

            if (eligible) {
                eligibleCandidates.push(diagnostic);
            }
        }

        // 時間順に並べる
        eligibleCandidates.sort(
            (a, b) => a.index - b.index
        );

        // 連続候補をグループ化
        const clusters = [];
        let currentCluster = [];

        eligibleCandidates.forEach(candidate => {
            if (currentCluster.length === 0) {
                currentCluster.push(candidate);
                return;
            }

            const previous =
                currentCluster[currentCluster.length - 1];

            if (candidate.index - previous.index <= 2) {
                currentCluster.push(candidate);
            } else {
                clusters.push(currentCluster);
                currentCluster = [candidate];
            }
        });

        if (currentCluster.length > 0) {
            clusters.push(currentCluster);
        }

        const sustainedClusters = clusters.filter(
            cluster => cluster.length >= 2
        );

        // 最初に現れた連続候補を優先
        let selectedCluster = null;

        if (sustainedClusters.length > 0) {
            selectedCluster = sustainedClusters[0];
        } else if (eligibleCandidates.length > 0) {
            selectedCluster = [eligibleCandidates[0]];
        }

        const bestCandidate =
            eligibleCandidates.length > 0
                ? eligibleCandidates.reduce(
                    (best, item) =>
                        item.candidateScore > best.candidateScore
                            ? item
                            : best,
                    eligibleCandidates[0]
                )
                : null;

        if (!selectedCluster) {
            const event = missingEvent(
                "踏切後の上昇と前方移動を十分に確認できませんでした"
            );

            event.searchStartIndex = searchStart;
            event.searchEndIndex = searchEnd;

            event.candidateIndex =
                bestCandidate ? bestCandidate.index : null;

            event.candidateScore =
                bestCandidate ? bestCandidate.candidateScore : null;

            event.selectedIndex = null;
            event.clusterLength = 0;

            event.sinkingDetected = null;
            event.sinkingStatus = "判定不能";
            event.risingDetected = false;
            event.transitionDetected = false;
            event.transitionJointCount = 0;

            event.diagnostics =
                candidateDiagnostics
                    .slice()
                    .sort((a, b) =>
                        b.candidateScore - a.candidateScore
                    )
                    .slice(0, 10);

            event.takeOffSignals = null;

            return event;
        }

        // 採用フレーム
        const selected = selectedCluster[0];

        const confidence = clamp(
            0.38 +
            Math.min(0.18, selected.movementScore * 0.20) +
            Math.min(0.12, selectedCluster.length * 0.04) +
            (selected.transitionDetected ? 0.05 : 0),
            0.35,
            0.78
        );

        const event = makeEvent(
            features.map(f => f.frame),
            selected.index,
            confidence,
            "踏切前後の上下動と前方移動から踏切候補を推定"
        );

        event.candidateIndex =
            bestCandidate ? bestCandidate.index : selected.index;

        event.candidateScore =
            bestCandidate ? bestCandidate.candidateScore : null;

        event.selectedIndex = selected.index;
        event.selectedFrame = selected.frame;

        event.clusterStartIndex = selectedCluster[0].index;

        event.clusterEndIndex =
            selectedCluster[selectedCluster.length - 1].index;

        event.clusterLength = selectedCluster.length;

        event.sinkingDetected =
            selected.sinkingCount >= 1;

        event.sinkingStatus =
            selected.sinkingCount >= 1
                ? "確認"
                : "明確な沈み込みは未確認";

        event.risingDetected =
            selected.risingEvidence;

        event.transitionDetected =
            selected.transitionDetected;

        event.transitionJointCount =
            selected.postRisingCount;

        event.takeOffSignals = {
            ankleMove: selected.ankleMove,
            hipMove: selected.hipMove,
            forwardMove: selected.forwardMove,

            leftRise: selected.leftRise,
            rightRise: selected.rightRise,
            hipRise: selected.hipRise,

            leftPreVelocity: selected.leftPreVelocity,
            rightPreVelocity: selected.rightPreVelocity,
            hipPreVelocity: selected.hipPreVelocity,

            leftPostVelocity: selected.leftPostVelocity,
            rightPostVelocity: selected.rightPostVelocity,
            hipPostVelocity: selected.hipPostVelocity,

            leftSinking: selected.leftSinking,
            rightSinking: selected.rightSinking,
            hipSinking: selected.hipSinking,

            leftRising: selected.leftRising,
            rightRising: selected.rightRising,
            hipRising: selected.hipRising,

            sinkingCount: selected.sinkingCount,
            risingCount: selected.risingCount,
            postRisingCount: selected.postRisingCount,

            transitionDetected: selected.transitionDetected,

            ankleScore: selected.ankleScore,
            hipScore: selected.hipScore,
            forwardScore: selected.forwardScore,

            movementScore: selected.movementScore
        };

        event.diagnostics =
            candidateDiagnostics
                .slice()
                .sort((a, b) =>
                    b.candidateScore - a.candidateScore
                )
                .slice(0, 10);

        event.clusterDiagnostics = selectedCluster;

        return event;
    }

    // -----------------------------------------------------
    // 手首の全フレーム診断
    // 検出範囲外・visibility不足も記録し、未検出理由を区別する
    // -----------------------------------------------------

    function buildWristTrackingDiagnostics(features) {
        const tracking = [];

        features.forEach(function (f) {
            const box = f.box;
            const landmarks = f.frame && Array.isArray(f.frame.landmarks)
                ? f.frame.landmarks
                : [];

            [
                { side: "left", landmarkIndex: 15 },
                { side: "right", landmarkIndex: 16 }
            ].forEach(function (item) {
                const raw = landmarks[item.landmarkIndex];
                const available = !!(
                    raw &&
                    Number.isFinite(raw.x) &&
                    Number.isFinite(raw.y)
                );

                if (!available) {
                    tracking.push({
                        index: f.index,
                        frame: getFrameNumber(f.frame, f.index),
                        side: item.side,
                        landmarkIndex: item.landmarkIndex,
                        landmarkAvailable: false,
                        visibility: null,
                        passesVisibility: false,
                        hasVaultBox: !!box,
                        relativeX: null,
                        relativeY: null,
                        inCandidateArea: false,
                        boxEstimated: !!f.boxEstimated,
                        reason: "手首ランドマークの座標なし"
                    });
                    return;
                }

                const visibility = Number.isFinite(raw.visibility)
                    ? raw.visibility
                    : 1;
                const passesVisibility =
                    visibility >= CONFIG.MIN_VISIBILITY;

                let relativeX = null;
                let relativeY = null;
                let position = null;

                if (box) {
                    relativeX = (raw.x - box.x) / box.width;
                    relativeY = (raw.y - box.y) / box.height;

                    if (passesVisibility) {
                        position = evaluateHandPosition(
                            {
                                x: raw.x,
                                y: raw.y,
                                visibility: visibility
                            },
                            box
                        );
                    }
                }

                let reason = "着手候補範囲内";
                if (!passesVisibility) {
                    reason = "visibilityが基準未満";
                } else if (!box) {
                    reason = "跳び箱位置なし";
                } else if (!position) {
                    reason = "着手候補範囲外";
                }

                tracking.push({
                    index: f.index,
                    frame: getFrameNumber(f.frame, f.index),
                    side: item.side,
                    landmarkIndex: item.landmarkIndex,
                    landmarkAvailable: true,
                    visibility: round(visibility),
                    passesVisibility: passesVisibility,
                    hasVaultBox: !!box,
                    x: round(raw.x),
                    y: round(raw.y),
                    relativeX: Number.isFinite(relativeX)
                        ? round(relativeX)
                        : null,
                    relativeY: Number.isFinite(relativeY)
                        ? round(relativeY)
                        : null,
                    inCandidateArea: !!position,
                    candidateArea: position ? position.type : null,
                    boxEstimated: !!f.boxEstimated,
                    reason: reason
                });
            });
        });

        return tracking;
    }

    // -----------------------------------------------------
    // 着手候補
    // -----------------------------------------------------

    function detectHandContact(features) {
        const candidates = [];
        const wristTracking = buildWristTrackingDiagnostics(features);

        features.forEach(function (f) {
            f.handCandidates.forEach(function (hand) {
                const nearby = features.slice(
                    Math.max(
                        0,
                        f.index - CONFIG.HAND_CONTINUITY_WINDOW
                    ),
                    Math.min(
                        features.length,
                        f.index + CONFIG.HAND_CONTINUITY_WINDOW + 1
                    )
                );

                const continuity = nearby.filter(
                    nearFrame =>
                        nearFrame.handCandidates.some(
                            other => other.side === hand.side
                        )
                ).length;

                const continuityScore = clamp(
                    continuity /
                        (CONFIG.HAND_CONTINUITY_WINDOW * 2 + 1),
                    0,
                    1
                );

                const confidence = clamp(
                    hand.position.score * 0.45 +
                    hand.visibility * 0.30 +
                    continuityScore * 0.25,
                    0,
                    0.90
                );

                candidates.push({
                    index: f.index,
                    side: hand.side,
                    type: hand.position.type,
                    confidence: confidence,
                    continuity: continuity,
                    relativeX: hand.position.relativeX,
                    relativeY: hand.position.relativeY,
                    topDistance: hand.position.topDistance,
                    cornerDistance:
                        hand.position.cornerVerticalDistance,
                    sideDistance: hand.position.sideDistance,
                    visibility: hand.visibility,
                    boxEstimated: !!f.boxEstimated
                });
            });
        });

        if (candidates.length === 0) {
            return {
                event: missingEvent(
                    "左右の手首が跳び箱の上面・角・側面境界の候補範囲に入りませんでした"
                ),
                candidates: [],
                nearestCandidates: [],
                wristTracking: wristTracking
            };
        }

        candidates.sort(
            (a, b) => b.confidence - a.confidence
        );

        const selected = candidates[0];

        const event = makeEvent(
            features.map(f => f.frame),
            selected.index,
            selected.confidence,
            selected.type +
                "にある手首を着手候補として検出（" +
                selected.side +
                "手）" +
                (selected.boxEstimated
                    ? "（跳び箱位置は前後フレームから補完）"
                    : "")
        );

        event.handSide = selected.side;
        event.contactArea = selected.type;
        event.boxEstimated = selected.boxEstimated;

        if (
            selected.confidence <
            CONFIG.MIN_HAND_CONFIDENCE
        ) {
            event.detected = false;
            event.reason =
                "着手候補はありますが信頼度が不足しています。教師による動画確認が必要です";
        }

        return {
            event: event,
            candidates: candidates.slice(0, 10).map(function (c) {
                return {
                    index: c.index,
                    frame: getFrameNumber(
                        features[c.index].frame,
                        c.index
                    ),
                    side: c.side,
                    contactArea: c.type,
                    confidence: round(c.confidence),
                    continuity: c.continuity,
                    relativeX: c.relativeX,
                    relativeY: c.relativeY,
                    visibility: round(c.visibility),
                    boxEstimated: c.boxEstimated
                };
            }),
            nearestCandidates: candidates.slice(0, 10),
            wristTracking: wristTracking
        };
    }

    
    function detectRotation(features, handIndex, landingIndex) {
        if (handIndex < 0) {
            return {
                start: missingEvent(
                    "着手候補がないため回転開始を推定できません"
                ),
                end: missingEvent(
                    "着手候補がないため回転終了を推定できません"
                )
            };
        }

        const endLimit = landingIndex >= 0
            ? landingIndex
            : features.length - 1;

        const angles = features.map(f => f.trunkAngle);
        const validAngles = angles.filter(Number.isFinite);

        if (validAngles.length < 5) {
            return {
                start: missingEvent(
                    "肩・腰の位置情報が不足しています"
                ),
                end: missingEvent(
                    "肩・腰の位置情報が不足しています"
                )
            };
        }

        const baseAngle = angles[handIndex];

        if (!Number.isFinite(baseAngle)) {
            return {
                start: missingEvent(
                    "着手時の体幹角度を取得できません"
                ),
                end: missingEvent(
                    "着手時の体幹角度を取得できません"
                )
            };
        }

        // 角度差を-180～180度の範囲に補正
        function angleDifference(a, b) {
            let diff = a - b;

            while (diff > 180) diff -= 360;
            while (diff < -180) diff += 360;

            return Math.abs(diff);
        }

        // 着手時からの最大角度変化を取得
        let maxChange = 0;
        let maxChangeIndex = -1;

        for (let i = handIndex + 1; i <= endLimit; i++) {
            if (!Number.isFinite(angles[i])) continue;

            const change = angleDifference(
                angles[i],
                baseAngle
            );

            if (change > maxChange) {
                maxChange = change;
                maxChangeIndex = i;
            }
        }

        if (maxChange < 15 || maxChangeIndex < 0) {
            return {
                start: missingEvent(
                    "体幹の角度変化が小さく、回転開始を判定できません"
                ),
                end: missingEvent(
                    "体幹の角度変化が小さく、回転終了を判定できません"
                )
            };
        }

        // 回転後半の角度安定を調べる
        const minimumSearchIndex = Math.max(
            maxChangeIndex + 1,
            handIndex +
                Math.ceil((endLimit - handIndex) * 0.5)
        );

        const STABLE_ANGLE_CHANGE = 3.0;
        const STABLE_INTERVALS = 4;

        let endIndex = -1;

        for (
            let i = minimumSearchIndex;
            i <= endLimit - STABLE_INTERVALS;
            i++
        ) {
            let stableCount = 0;

            for (
                let j = i;
                j < i + STABLE_INTERVALS;
                j++
            ) {
                if (
                    !Number.isFinite(angles[j]) ||
                    !Number.isFinite(angles[j + 1])
                ) {
                    break;
                }

                const difference = angleDifference(
                    angles[j + 1],
                    angles[j]
                );

                if (difference <= STABLE_ANGLE_CHANGE) {
                    stableCount++;
                } else {
                    break;
                }
            }

            if (stableCount === STABLE_INTERVALS) {
                endIndex = i;
                break;
            }
        }

        const confidence = clamp(
            maxChange / 120,
            0.25,
            0.65
        );

        // 安定区間が見つからない場合は、
        // 最大角度変化の位置を暫定候補として残す
        if (endIndex < 0) {
            endIndex = maxChangeIndex;
        }

        const endReason = endIndex === maxChangeIndex
            ? "体幹角度の安定区間を確認できず、最大角度変化位置を暫定候補として検出"
            : "回転後半に体幹角度の変化が連続して小さくなった位置を回転終了候補として検出";

        return {
            start: makeEvent(
                features.map(f => f.frame),
                handIndex,
                confidence,
                "着手後の体幹角度変化から回転開始候補を推定"
            ),
            end: makeEvent(
                features.map(f => f.frame),
                endIndex,
                confidence,
                endReason
            )
        };
    }


    // -----------------------------------------------------
    // 腰・脚の通過候補
    // -----------------------------------------------------

    function detectBodyPass(
        features,
        handIndex,
        rotationEndIndex,
        landingIndex,
        stableVault
    ) {
        if (handIndex < 0) {
            return missingEvent(
                "着手候補がないため通過を推定できません"
            );
        }

        if (!stableVault || !stableVault.detected) {
            return missingEvent(
                "跳び箱の安定した基準位置を作れないため通過を判定できません"
            );
        }

  const referenceBox = stableVault.box;
const start = handIndex + 1;


        let end;

        // Ver2.3：腰・脚の通過を探す範囲を拡大
        if (landingIndex >= start) {
            // 着地候補がある場合は、その直前まで探索
            end = Math.max(start, landingIndex - 1);
        } else {
            // 着地候補がない場合は、動画の85%まで探索
            const fallbackEnd = Math.floor(
                features.length * 0.85
            );

            const afterRotationEnd =
                rotationEndIndex >= start &&
                rotationEndIndex < features.length
                    ? rotationEndIndex +
                        CONFIG.BODY_PASS_AFTER_ROTATION
                    : start;

            end = Math.min(
                features.length - 1,
                Math.max(fallbackEnd, afterRotationEnd)
            );
        }


        const relativeYByIndex =
            new Array(features.length).fill(null);

        const relativeXByIndex =
            new Array(features.length).fill(null);

        for (let i = start; i <= end; i++) {
            const f = features[i];

            if (!f || !f.hip) continue;

            relativeXByIndex[i] =
                (f.hip.x - referenceBox.x) /
                referenceBox.width;

            relativeYByIndex[i] =
                (f.hip.y - referenceBox.y) /
                referenceBox.height;
        }

        let bestIndex = -1;
        let bestScore = -Infinity;
        let candidateCount = 0;

        const diagnostics = [];

        for (let i = start; i <= end; i++) {
            const f = features[i];

            if (!f || !f.hip) continue;

            const relativeX = relativeXByIndex[i];
            const relativeY = relativeYByIndex[i];

            if (
                !Number.isFinite(relativeX) ||
                !Number.isFinite(relativeY)
            ) {
                continue;
            }

            const horizontalInside =
                relativeX >= -CONFIG.BODY_PASS_MARGIN_X &&
                relativeX <= CONFIG.BODY_PASS_MAX_RELATIVE_X;

            const verticalInside =
                relativeY >= -CONFIG.BODY_PASS_MARGIN_Y &&
                relativeY <= CONFIG.BODY_PASS_MARGIN_Y;

            if (!horizontalInside || !verticalInside) {
                diagnostics.push({
                    index: i,
                    frame: getFrameNumber(f.frame, i),
                    relativeX: round(relativeX),
                    relativeY: round(relativeY),
                    reason: !horizontalInside
                        ? "左右範囲外"
                        : "上下範囲外"
                });

                continue;
            }

            const legPoints = [
                f.knee,
                f.ankle
            ].filter(Boolean);

            if (legPoints.length === 0) {
                diagnostics.push({
                    index: i,
                    frame: getFrameNumber(f.frame, i),
                    relativeX: round(relativeX),
                    relativeY: round(relativeY),
                    reason: "膝・足首データなし"
                });

                continue;
            }

            candidateCount++;

            const horizontalScore = clamp(
                1 - Math.abs(relativeX - 0.45) / 1.25,
                0,
                1
            );

            const verticalScore = clamp(
                1 - Math.abs(relativeY) /
                    CONFIG.BODY_PASS_MARGIN_Y,
                0,
                1
            );

            const legsAboveHip = legPoints.some(
                point => point.y < f.hip.y
            );

            const legScore = legsAboveHip ? 1 : 0;

            let previousRelativeY = null;

            for (
                let j = i - 1;
                j >= Math.max(start, i - 3);
                j--
            ) {
                if (
                    Number.isFinite(relativeYByIndex[j])
                ) {
                    previousRelativeY =
                        relativeYByIndex[j];
                    break;
                }
            }

            let trajectoryScore = 0;

            if (Number.isFinite(previousRelativeY)) {
                const upwardMovement =
                    previousRelativeY - relativeY;

                if (upwardMovement > 0.02) {
                    trajectoryScore = 0.5;
                }

                if (
                    previousRelativeY >= 0 &&
                    relativeY <= 0 &&
                    Math.abs(relativeY) <= 0.30
                ) {
                    trajectoryScore = 1;
                }
            }

            const score =
                horizontalScore * 0.25 +
                verticalScore * 0.35 +
                legScore * 0.25 +
                trajectoryScore * 0.15;

            const diagnostic = {
                index: i,
                frame: getFrameNumber(f.frame, i),
                time: getTime(f.frame),
                relativeX: round(relativeX),
                relativeY: round(relativeY),
                horizontalScore: round(horizontalScore),
                verticalScore: round(verticalScore),
                legsAboveHip: legsAboveHip,
                legPointCount: legPoints.length,
                trajectoryScore: round(trajectoryScore),
                previousRelativeY:
                    Number.isFinite(previousRelativeY)
                        ? round(previousRelativeY)
                        : null,
                score: round(score),
                reason: "位置条件OK"
            };

            diagnostics.push(diagnostic);

            if (score > bestScore) {
                bestScore = score;
                bestIndex = i;
            }
        }

        diagnostics.sort(function (a, b) {
            return (b.score || 0) - (a.score || 0);
        });

        if (
            bestIndex < 0 ||
            bestScore < CONFIG.BODY_PASS_MIN_SCORE
        ) {
            const event = missingEvent(
                candidateCount === 0
                    ? "回転中に腰・脚と天板の位置条件を満たす候補がありませんでした"
                    : "腰・脚の通過候補はありますが、評価点が不足しています"
            );

            event.candidateCount = candidateCount;
            event.bestScore = round(
                Number.isFinite(bestScore) ? bestScore : 0
            );

            event.searchStartIndex = start;
            event.searchEndIndex = end;

            event.stableVaultBox = {
                x: round(referenceBox.x),
                y: round(referenceBox.y),
                width: round(referenceBox.width),
                height: round(referenceBox.height)
            };

            event.candidates = diagnostics.slice(0, 15);

            return event;
        }

        const event = makeEvent(
            features.map(f => f.frame),
            bestIndex,
            clamp(0.35 + bestScore * 0.30, 0.35, 0.65),
            "安定化した天板位置と回転中の腰・脚の位置関係から通過候補を推定"
        );

        event.candidateCount = candidateCount;
        event.bestScore = round(bestScore);
        event.searchStartIndex = start;
        event.searchEndIndex = end;

        event.stableVaultBox = {
            x: round(referenceBox.x),
            y: round(referenceBox.y),
            width: round(referenceBox.width),
            height: round(referenceBox.height)
        };

        event.candidates = diagnostics.slice(0, 15);

        return event;
    }

    // -----------------------------------------------------
    // 着地候補
    // -----------------------------------------------------

    function detectLanding(features, ankleValues) {
        const start = Math.floor(features.length * 0.45);

        if (features.length - start < 3) {
            return missingEvent(
                "着地判定に必要なフレーム数が不足しています"
            );
        }

        let bestIndex = -1;
        let bestScore = -Infinity;

        for (
            let i = start + 1;
            i < features.length - 1;
            i++
        ) {
            const ankle = features[i].ankle;

            if (!ankle) continue;

            const signedVelocity =
                getVelocityIfAvailable(ankleValues, i);

            if (!Number.isFinite(signedVelocity)) {
                continue;
            }

            const velocity = Math.abs(signedVelocity);
            const next = features[i + 1].ankle;

            if (!next) continue;

            const stability = Math.abs(next.y - ankle.y);

            const score =
                1 / (1 + velocity * 20 + stability * 20);

            if (score > bestScore) {
                bestScore = score;
                bestIndex = i;
            }
        }

        if (bestIndex < 0 || bestScore < 0.2) {
            return missingEvent(
                "足首の位置が安定する着地候補を検出できませんでした"
            );
        }

        return makeEvent(
            features.map(f => f.frame),
            bestIndex,
            clamp(bestScore, 0.25, 0.65),
            "足首の移動が小さくなる位置から着地候補を推定"
        );
    }

    // -----------------------------------------------------
    // メイン処理
    // -----------------------------------------------------

    function detectForwardRollPhases(frames) {
        const warnings = [];

        if (
            !Array.isArray(frames) ||
            frames.length < CONFIG.MIN_FRAMES
        ) {
            lastForwardRollPhaseResult = {
                version: VERSION,
                success: false,
                message: "骨格データが不足しています",
                frameCount: Array.isArray(frames)
                    ? frames.length
                    : 0,
                detected: {},
                warnings: [
                    "12フレーム以上の骨格データが必要です"
                ]
            };

            return lastForwardRollPhaseResult;
        }

        const features = buildFeatures(frames);

        const validVaultCount = features.filter(
            f => !!f.box
        ).length;

        const validHipCount = features.filter(
            f => !!f.hip
        ).length;

        if (validVaultCount < CONFIG.BOX_MIN_DETECTIONS) {
            warnings.push(
                "跳び箱の検出フレームが少ないため、通過判定の精度が低い可能性があります"
            );
        }

        if (validHipCount < 5) {
            warnings.push(
                "腰の骨格データが不足しています"
            );
        }

        const stableVault = buildStableVaultBox(features);

        if (!stableVault.detected) {
            warnings.push(stableVault.reason);
        }

        const boxInterpolation =
            buildInterpolatedVaultBoxes(features);

        if (boxInterpolation.interpolatedCount > 0) {
            warnings.push(
                "跳び箱が一時的に検出できなかった " +
                boxInterpolation.interpolatedCount +
                " フレームについて、前後の検出位置から補完しました。"
            );
        }

        if (
            boxInterpolation.maximumGap >
            CONFIG.BOX_MAX_INTERPOLATION_GAP
        ) {
            warnings.push(
                "跳び箱の検出欠損が長いため、一部フレームは補完していません。"
            );
        }

        // 補完後の跳び箱位置を使って手首候補を再計算
        features.forEach(function (f) {
            f.handCandidates = [];

            if (!f.box) return;

            const wrists = getWristCandidates(f.frame);

            wrists.forEach(function (item) {
                const position = evaluateHandPosition(
                    item.point,
                    f.box
                );

                if (!position) return;

                f.handCandidates.push({
                    side: item.side,
                    point: item.point,
                    position: position,
                    visibility: item.point.visibility
                });
            });
        });

        const hipValues = smoothValues(
            features.map(f => f.hip ? f.hip.y : null),
            CONFIG.SMOOTH_WINDOW
        );

        const hipXValues = smoothValues(
            features.map(f => f.hip ? f.hip.x : null),
            CONFIG.SMOOTH_WINDOW
        );

        const kneeValues = smoothValues(
            features.map(f => f.knee ? f.knee.y : null),
            CONFIG.SMOOTH_WINDOW
        );

        const ankleValues = smoothValues(
            features.map(f => f.ankle ? f.ankle.y : null),
            CONFIG.SMOOTH_WINDOW
        );

        const leftAnkleValues = smoothValues(
            features.map(
                f => f.leftAnkle ? f.leftAnkle.y : null
            ),
            CONFIG.SMOOTH_WINDOW
        );

        const rightAnkleValues = smoothValues(
            features.map(
                f => f.rightAnkle ? f.rightAnkle.y : null
            ),
            CONFIG.SMOOTH_WINDOW
        );

        const handResult = detectHandContact(features);

        const handIndex = handResult.event.detected
            ? handResult.event.index
            : -1;

        // Ver2.1：踏切検出専用の未平滑化データ
        // 着地など、ほかの処理には従来の平滑化データを使用する
        const takeOffHipValues =
            features.map(f => f.hip ? f.hip.y : null);

        const takeOffKneeValues =
            features.map(f => f.knee ? f.knee.y : null);

        const takeOffAnkleValues =
            features.map(f => f.ankle ? f.ankle.y : null);

        const takeOffLeftAnkleValues =
            features.map(f =>
                f.leftAnkle ? f.leftAnkle.y : null
            );

        const takeOffRightAnkleValues =
            features.map(f =>
                f.rightAnkle ? f.rightAnkle.y : null
            );

        const takeOffHipXValues =
            features.map(f => f.hip ? f.hip.x : null);

        // 踏切検出は着手候補に依存しない
        const takeOff = detectTakeOff(
            features,
            takeOffHipValues,
            takeOffKneeValues,
            takeOffAnkleValues,
            takeOffLeftAnkleValues,
            takeOffRightAnkleValues,
            takeOffHipXValues
        );

        const landing = detectLanding(
            features,
            ankleValues
        );

        const landingIndex = landing.detected
            ? landing.index
            : -1;

        const rotation = detectRotation(
            features,
            handIndex,
            landingIndex
        );

        const rotationEndIndex = rotation.end.detected
            ? rotation.end.index
            : -1;

        const bodyPass = detectBodyPass(
            features,
            handIndex,
            rotationEndIndex,
            landingIndex,
            stableVault
        );

        const success =
            takeOff.detected ||
            handResult.event.detected ||
            landing.detected;

        lastForwardRollPhaseResult = {
            version: VERSION,
            success: success,

            message: success
                ? "台上前転の動作候補を検出しました"
                : "動作候補を十分に検出できませんでした",

            frameCount: frames.length,

            detected: {
                takeOff: takeOff,
                handContact: handResult.event,
                rotationStart: rotation.start,
                rotationEnd: rotation.end,
                bodyPass: bodyPass,
                landing: landing
            },

            handCandidates: handResult.candidates,

            diagnostics: {
                vaultDetected:
                    stableVault.detected,

                vaultFrameCount:
                    validVaultCount,

                vaultInterpolatedFrameCount:
                    boxInterpolation.interpolatedCount,

                vaultMaximumGap:
                    boxInterpolation.maximumGap,

                hipFrameCount:
                    validHipCount,

                totalFrameCount:
                    frames.length,

                handCandidateCount:
                    handResult.candidates.length,

                // 左右の手首を全フレームで診断
                wristTracking:
                    handResult.wristTracking || [],

                wristTrackingSummary: {
                    leftAvailable: (handResult.wristTracking || []).filter(
                        item => item.side === "left" && item.landmarkAvailable
                    ).length,
                    rightAvailable: (handResult.wristTracking || []).filter(
                        item => item.side === "right" && item.landmarkAvailable
                    ).length,
                    leftPassesVisibility: (handResult.wristTracking || []).filter(
                        item => item.side === "left" && item.passesVisibility
                    ).length,
                    rightPassesVisibility: (handResult.wristTracking || []).filter(
                        item => item.side === "right" && item.passesVisibility
                    ).length,
                    leftInCandidateArea: (handResult.wristTracking || []).filter(
                        item => item.side === "left" && item.inCandidateArea
                    ).length,
                    rightInCandidateArea: (handResult.wristTracking || []).filter(
                        item => item.side === "right" && item.inCandidateArea
                    ).length
                },

                takeOffSignals:
                    takeOff.takeOffSignals || null,

                takeOffCandidateIndex:
                    takeOff.candidateIndex ?? null,

                takeOffCandidateScore:
                    takeOff.candidateScore ?? null,

                takeOffDiagnostics:
                    takeOff.diagnostics || [],

                // 踏切の沈み込み診断
                sinkingDetected:
                    !!takeOff.sinkingDetected,

                takeOffSinkingDetected:
                    !!takeOff.sinkingDetected,

                takeOffRisingDetected:
                    !!takeOff.risingDetected,

                takeOffTransitionJointCount:
                    takeOff.transitionJointCount || 0,

                bodyPassCandidateCount:
                    bodyPass.candidateCount || 0,

                bodyPassBestScore:
                    bodyPass.bestScore || 0,

                // 腰・脚の通過候補の詳細診断
                bodyPassDiagnostics:
                    bodyPass.candidates || [],

                bodyPassSearchStartIndex:
                    bodyPass.searchStartIndex ?? null,

                bodyPassSearchEndIndex:
                    bodyPass.searchEndIndex ?? null,

                stableVaultBox:
                    stableVault.detected
                        ? {
                            x: stableVault.box.x,
                            y: stableVault.box.y,
                            width: stableVault.box.width,
                            height: stableVault.box.height,
                            centerX: stableVault.centerX,
                            centerY: stableVault.centerY,
                            detectionCount:
                                stableVault.detectionCount
                        }
                        : null,

                rotationSearchEndIndex:
                    rotationEndIndex,

                landingIndex:
                    landingIndex
            },

            warnings: warnings.concat([
                "踏切候補は骨格位置から推定しています。実際にロイター板へ接触した瞬間を確定するものではありません。",
                "画面左から右への移動を前提とした検出です。",
                "頭部や首の接触、回転中の安全性は、この検出結果だけでは判定できません。",
                "採点前に必ず教師が動画を確認してください。"
            ])
        };

        return lastForwardRollPhaseResult;
    }

    // -----------------------------------------------------
    // 初期化・結果取得
    // -----------------------------------------------------

    function clearForwardRollPhase() {
        lastForwardRollPhaseResult = null;
    }

    function getLastForwardRollPhaseResult() {
        return lastForwardRollPhaseResult;
    }

    // -----------------------------------------------------
    // 外部公開
    // -----------------------------------------------------

    window.detectForwardRollPhases =
        detectForwardRollPhases;

    window.clearForwardRollPhase =
        clearForwardRollPhase;

    window.getLastForwardRollPhaseResult =
        getLastForwardRollPhaseResult;

    console.log(
        "forwardRollPhase.js Ver" +
        VERSION +
        " 読み込み成功"
    );

})();
