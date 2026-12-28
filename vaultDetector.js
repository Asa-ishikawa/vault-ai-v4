
/* =========================================================
   跳び箱AI採点システム
   vaultDetector.js Ver8.4

   診断機能追加版

   ・白い天板候補を抽出
   ・天板の厚みと横長形状を確認
   ・天板直下の木製本体の高さを確認
   ・木製部分の連続性を確認
   ・候補ごとの除外理由を記録
   ・既存の検出条件・採点基準は変更しない
========================================================= */

(function () {
    "use strict";

    const VERSION = "8.4";
    const ANALYSIS_WIDTH = 320;

    // 白い天板の色判定
    function isWhiteTop(r, g, b) {
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);

        return (
            r >= 155 &&
            g >= 155 &&
            b >= 145 &&
            max - min <= 75 &&
            (r + g + b) / 3 >= 170
        );
    }

    // 茶色い木製本体の色判定
    function isBrownBody(r, g, b) {
        return (
            r >= 55 &&
            r <= 190 &&
            g >= 25 &&
            g <= 145 &&
            b <= 110 &&
            r > g * 1.18 &&
            g > b * 1.05
        );
    }

    // 解析用画像を作成
    function createAnalysisImage(source) {
        if (!source) {
            throw new Error("画像が指定されていません。");
        }

        const sourceWidth =
            source.videoWidth || source.width;

        const sourceHeight =
            source.videoHeight || source.height;

        if (!sourceWidth || !sourceHeight) {
            throw new Error(
                "動画の画像サイズを取得できません。"
            );
        }

        const width = ANALYSIS_WIDTH;

        const height = Math.max(
            1,
            Math.round(
                sourceHeight * width / sourceWidth
            )
        );

        const canvas = document.createElement("canvas");

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d", {
            willReadFrequently: true
        });

        if (!ctx) {
            throw new Error(
                "画像解析用Canvasを作成できません。"
            );
        }

        ctx.drawImage(
            source,
            0,
            0,
            width,
            height
        );

        return {
            canvas,
            ctx,
            width,
            height,
            sourceWidth,
            sourceHeight
        };
    }

    // 白色領域の連結成分を検出
    function findWhiteComponents(
        imageData,
        width,
        height
    ) {
        const data = imageData.data;
        const length = width * height;

        const mask = new Uint8Array(length);
        const visited = new Uint8Array(length);

        for (let i = 0; i < length; i++) {
            const p = i * 4;

            if (
                isWhiteTop(
                    data[p],
                    data[p + 1],
                    data[p + 2]
                )
            ) {
                mask[i] = 1;
            }
        }

        const queue = new Int32Array(length);
        const components = [];

        const dx = [
            -1, 0, 1,
            -1, 1,
            -1, 0, 1
        ];

        const dy = [
            -1, -1, -1,
            0, 0,
            1, 1, 1
        ];

        for (let start = 0; start < length; start++) {
            if (!mask[start] || visited[start]) {
                continue;
            }

            let head = 0;
            let tail = 0;

            queue[tail++] = start;
            visited[start] = 1;

            let minX = width;
            let minY = height;
            let maxX = 0;
            let maxY = 0;
            let area = 0;

            while (head < tail) {
                const index = queue[head++];

                const x = index % width;
                const y = Math.floor(index / width);

                area++;

                minX = Math.min(minX, x);
                minY = Math.min(minY, y);
                maxX = Math.max(maxX, x);
                maxY = Math.max(maxY, y);

                for (let d = 0; d < 8; d++) {
                    const nx = x + dx[d];
                    const ny = y + dy[d];

                    if (
                        nx < 0 ||
                        ny < 0 ||
                        nx >= width ||
                        ny >= height
                    ) {
                        continue;
                    }

                    const next = ny * width + nx;

                    if (
                        mask[next] &&
                        !visited[next]
                    ) {
                        visited[next] = 1;
                        queue[tail++] = next;
                    }
                }
            }

            const boxWidth = maxX - minX + 1;
            const boxHeight = maxY - minY + 1;

            if (boxHeight <= 0) {
                continue;
            }

            components.push({
                x: minX,
                y: minY,
                width: boxWidth,
                height: boxHeight,
                area,
                aspect: boxWidth / boxHeight,
                density:
                    area / (boxWidth * boxHeight)
            });
        }

        return components;
    }

    // 天板直下の木製本体を確認
    function checkBrownBody(
        imageData,
        width,
        height,
        candidate
    ) {
        const data = imageData.data;

        const x1 = Math.max(
            0,
            candidate.x +
            Math.round(candidate.width * 0.20)
        );

        const x2 = Math.min(
            width,
            candidate.x +
            Math.round(candidate.width * 0.80)
        );

        const y1 =
            candidate.y + candidate.height;

        const bandHeight = Math.max(
            12,
            Math.min(
                Math.round(height * 0.35),
                Math.round(candidate.width * 0.45)
            )
        );

        const y2 = Math.min(
            height,
            y1 + bandHeight
        );

        let sampled = 0;
        let brown = 0;

        let rowsChecked = 0;
        let rowsWithBrown = 0;

        let bestRowCoverage = 0;
        let longestBrownRun = 0;
        let currentBrownRun = 0;

        let brownXTotal = 0;
        let brownYTotal = 0;

        let minBrownY = height;
        let maxBrownY = 0;

        for (let y = y1; y < y2; y += 2) {
            let rowSampled = 0;
            let rowBrown = 0;

            for (let x = x1; x < x2; x += 2) {
                const p = (y * width + x) * 4;

                const r = data[p];
                const g = data[p + 1];
                const b = data[p + 2];

                sampled++;
                rowSampled++;

                if (isBrownBody(r, g, b)) {
                    brown++;
                    rowBrown++;

                    brownXTotal += x;
                    brownYTotal += y;

                    minBrownY = Math.min(minBrownY, y);
                    maxBrownY = Math.max(maxBrownY, y);
                }
            }

            if (rowSampled > 0) {
                rowsChecked++;

                const rowCoverage =
                    rowBrown / rowSampled;

                bestRowCoverage = Math.max(
                    bestRowCoverage,
                    rowCoverage
                );

                if (rowCoverage >= 0.22) {
                    rowsWithBrown++;
                    currentBrownRun++;

                    longestBrownRun = Math.max(
                        longestBrownRun,
                        currentBrownRun
                    );
                } else {
                    currentBrownRun = 0;
                }
            }
        }

        const ratio =
            sampled > 0 ? brown / sampled : 0;

        const brownCenterX =
            brown > 0
                ? brownXTotal / brown
                : null;

        const brownCenterY =
            brown > 0
                ? brownYTotal / brown
                : null;

        const candidateCenterX =
            candidate.x + candidate.width / 2;

        const centerOffsetRatio =
            brownCenterX === null
                ? 1
                : Math.abs(
                    brownCenterX - candidateCenterX
                ) / Math.max(1, candidate.width);

        const rowCoverageRatio =
            rowsChecked > 0
                ? rowsWithBrown / rowsChecked
                : 0;

        const verticalBrownHeight =
            brown > 0
                ? maxBrownY - minBrownY
                : 0;

        const verticalHeightRatio =
            verticalBrownHeight /
            Math.max(1, candidate.width);

        // 木製本体として認める条件
        const valid =
            ratio >= 0.22 &&
            rowsWithBrown >= 6 &&
            rowCoverageRatio >= 0.35 &&
            bestRowCoverage >= 0.40 &&
            longestBrownRun >= 4 &&
            centerOffsetRatio <= 0.35 &&
            verticalHeightRatio >= 0.10;

        return {
            sampled,
            brown,
            ratio,
            rowsChecked,
            rowsWithBrown,
            rowCoverageRatio,
            bestRowCoverage,
            longestBrownRun,
            brownCenterX,
            brownCenterY,
            centerOffsetRatio,
            verticalBrownHeight,
            verticalHeightRatio,
            valid,

            scanArea: {
                x1,
                x2,
                y1,
                y2,
                width: x2 - x1,
                height: y2 - y1
            }
        };
    }

    // 木製本体の不合格理由を記録
    function getBodyFailureReasons(body) {
        const reasons = [];

        if (body.ratio < 0.22) {
            reasons.push("茶色比率不足");
        }

        if (body.rowsWithBrown < 6) {
            reasons.push("茶色を含む行数不足");
        }

        if (body.rowCoverageRatio < 0.35) {
            reasons.push("行方向の連続性不足");
        }

        if (body.bestRowCoverage < 0.40) {
            reasons.push("最大行カバー率不足");
        }

        if (body.longestBrownRun < 4) {
            reasons.push("連続行数不足");
        }

        if (body.centerOffsetRatio > 0.35) {
            reasons.push("木製部分の中心位置不一致");
        }

        if (body.verticalHeightRatio < 0.10) {
            reasons.push("木製部分の高さ不足");
        }

        return reasons;
    }

    // 跳び箱の天板を検出・診断する
    function detectVaultBox(source) {
        const image = createAnalysisImage(source);

        const imageData = image.ctx.getImageData(
            0,
            0,
            image.width,
            image.height
        );

        const components = findWhiteComponents(
            imageData,
            image.width,
            image.height
        );

        const candidates = [];

        // 検出過程の診断情報
        const diagnostics = {
            whiteComponents: components.length,
            edgeRejected: 0,
            shapeRejected: 0,
            sizeRejected: 0,
            centerRejected: 0,
            densityRejected: 0,
            bodyChecked: 0,
            bodyRejected: 0,
            shapeCandidates: 0,
            finalCandidates: 0,
            failureReason: "",
            bestBody: null,

            // 元の白色領域情報
            rawTopRegionComponents: components
                .filter(c =>
                    c.x >= 70 &&
                    c.x <= 220 &&
                    c.y >= 40 &&
                    c.y <= 170
                )
                .map(c => ({
                    x: c.x,
                    y: c.y,
                    width: c.width,
                    height: c.height,
                    aspect: c.aspect,
                    density: c.density
                })),

            // 全候補の判定結果
            componentEvaluations: []
        };

        const edgeMarginX =
            image.width * 0.025;

        const edgeMarginY =
            image.height * 0.015;

        for (const component of components) {
            const centerX =
                component.x + component.width / 2;

            const centerY =
                component.y + component.height / 2;

            const widthRatio =
                component.width / image.width;

            const heightRatio =
                component.height / image.height;

            const centerXRatio =
                centerX / image.width;

            const centerYRatio =
                centerY / image.height;

            // 診断用の候補情報
            const detail = {
                x: component.x,
                y: component.y,
                width: component.width,
                height: component.height,
                aspect: component.aspect,
                density: component.density,

                widthRatio,
                heightRatio,
                centerXRatio,
                centerYRatio,

                rejectionReason: "",
                bodyValid: null,
                bodyReasons: []
            };

            // 画像端に接する候補を除外
            if (
                component.x <= edgeMarginX ||
                component.x + component.width >=
                    image.width - edgeMarginX ||
                component.y <= edgeMarginY ||
                component.y + component.height >=
                    image.height - edgeMarginY
            ) {
                diagnostics.edgeRejected++;

                detail.rejectionReason = "画像端条件";

                diagnostics.componentEvaluations.push(detail);
                continue;
            }

            // 天板の形状
            if (
                component.aspect < 2.4 ||
                component.aspect > 10.0
            ) {
                diagnostics.shapeRejected++;

                detail.rejectionReason = "形状条件";

                diagnostics.componentEvaluations.push(detail);
                continue;
            }

            // 天板の大きさ
            if (
                widthRatio < 0.10 ||
                widthRatio > 0.85 ||
                heightRatio < 0.018 ||
                heightRatio > 0.13
            ) {
                diagnostics.sizeRejected++;

                detail.rejectionReason = "大きさ条件";

                diagnostics.componentEvaluations.push(detail);
                continue;
            }

            // 天板の位置
            if (
                centerXRatio < 0.08 ||
                centerXRatio > 0.92 ||
                centerYRatio < 0.45 ||
                centerYRatio > 0.90
            ) {
                diagnostics.centerRejected++;

                detail.rejectionReason = "位置条件";

                diagnostics.componentEvaluations.push(detail);
                continue;
            }

            // 白色領域の密度
            if (component.density < 0.12) {
                diagnostics.densityRejected++;

                detail.rejectionReason = "密度条件";

                diagnostics.componentEvaluations.push(detail);
                continue;
            }

            diagnostics.shapeCandidates++;

            // 既存の診断表示との互換性を維持
            if (!diagnostics.componentDetails) {
                diagnostics.componentDetails = [];
            }

            diagnostics.componentDetails.push({
                x: component.x,
                y: component.y,
                width: component.width,
                height: component.height,
                aspect: component.aspect,
                density: component.density
            });

            detail.rejectionReason = "木製本体確認へ";

            // 天板直下の木製本体を確認
            const body = checkBrownBody(
                imageData,
                image.width,
                image.height,
                component
            );

            diagnostics.bodyChecked++;

            detail.bodyValid = body.valid;
            detail.bodyReasons =
                getBodyFailureReasons(body);

            detail.bodyRatio = body.ratio;
            detail.bodyRowsWithBrown = body.rowsWithBrown;
            detail.bodyRowCoverageRatio = body.rowCoverageRatio;
            detail.bodyBestRowCoverage = body.bestRowCoverage;
            detail.bodyLongestBrownRun = body.longestBrownRun;
            detail.bodyCenterOffsetRatio = body.centerOffsetRatio;
            detail.bodyVerticalHeightRatio = body.verticalHeightRatio;

            // 最も有力な木製本体の診断値を保存
            if (
                !diagnostics.bestBody ||
                body.ratio >
                    diagnostics.bestBody.ratio
            ) {
                diagnostics.bestBody = {
                    x: component.x,
                    y: component.y,
                    width: component.width,
                    height: component.height,
                    aspect: component.aspect,
                    density: component.density,

                    sampled: body.sampled,
                    brown: body.brown,
                    scanArea: body.scanArea,

                    ratio: body.ratio,
                    rowsWithBrown: body.rowsWithBrown,
                    rowCoverageRatio: body.rowCoverageRatio,
                    bestRowCoverage: body.bestRowCoverage,
                    longestBrownRun: body.longestBrownRun,
                    centerOffsetRatio: body.centerOffsetRatio,
                    verticalHeightRatio: body.verticalHeightRatio,

                    valid: body.valid
                };
            }

            if (!body.valid) {
                diagnostics.bodyRejected++;

                detail.rejectionReason = "木製本体条件";

                diagnostics.componentEvaluations.push(detail);
                continue;
            }

            detail.rejectionReason = "合格";

            diagnostics.componentEvaluations.push(detail);

            // 候補の評価点
            const score =
                component.density * 20 +
                Math.min(widthRatio, 0.7) * 20 +
                Math.min(body.ratio, 0.7) * 20 +
                body.rowCoverageRatio * 15 +
                body.bestRowCoverage * 10 +
                Math.min(
                    body.verticalHeightRatio,
                    0.5
                ) * 30;

            candidates.push({
                component,
                body,
                score
            });
        }

        diagnostics.finalCandidates = candidates.length;

        // 検出失敗時の理由を判定
        if (candidates.length === 0) {
            if (components.length === 0) {
                diagnostics.failureReason =
                    "白色領域を検出できませんでした。";
            } else if (
                diagnostics.shapeCandidates === 0
            ) {
                diagnostics.failureReason =
                    "白色領域はありますが、天板の形状・大きさ・位置・密度条件を通過しませんでした。";
            } else if (
                diagnostics.bodyChecked > 0 &&
                diagnostics.bodyRejected > 0
            ) {
                diagnostics.failureReason =
                    "天板候補はありますが、木製本体の連続性条件を満たしませんでした。";
            } else {
                diagnostics.failureReason =
                    "天板候補を最終選択できませんでした。";
            }

            return {
                detected: false,
                type: "wooden",
                confidence: 0,
                message: diagnostics.failureReason,
                candidates: 0,
                diagnostics
            };
        }

        // 最も跳び箱らしい候補を選ぶ
        candidates.sort(
            (a, b) => b.score - a.score
        );

        const best = candidates[0];
        const c = best.component;

        const scaleX =
            image.sourceWidth / image.width;

        const scaleY =
            image.sourceHeight / image.height;

        const x = c.x * scaleX;
        const y = c.y * scaleY;
        const w = c.width * scaleX;
        const h = c.height * scaleY;

        const confidence = Math.max(
            0,
            Math.min(1, best.score / 100)
        );

        diagnostics.failureReason = "検出成功";

        return {
            detected: true,
            type: "wooden",
            confidence,

            message:
                "天板と木製本体の位置関係を確認しました。",

            candidates: candidates.length,

            x,
            y,
            width: w,
            height: h,

            normalized: {
                x: x / image.sourceWidth,
                y: y / image.sourceHeight,
                width: w / image.sourceWidth,
                height: h / image.sourceHeight
            },

            bodyRatio: best.body.ratio,
            bodyRowsWithBrown: best.body.rowsWithBrown,
            bodyRowCoverage: best.body.rowCoverageRatio,
            bodyCenterOffset: best.body.centerOffsetRatio,
            bodyVerticalHeight: best.body.verticalBrownHeight,
            bodyVerticalHeightRatio:
                best.body.verticalHeightRatio,

            aspect: c.aspect,
            density: c.density,

            diagnostics
        };
    }

    // 指定時刻の動画フレームで検出
    async function detectVaultBoxAtTime(video, time) {
        if (!video) {
            throw new Error(
                "動画が指定されていません。"
            );
        }

        const targetTime = Number(time);

        if (!Number.isFinite(targetTime)) {
            throw new Error(
                "検出する動画時刻が不正です。"
            );
        }

        const duration = Number(video.duration);

        const safeTime = Number.isFinite(duration)
            ? Math.max(0, Math.min(targetTime, duration))
            : Math.max(0, targetTime);

        if (
            Math.abs(video.currentTime - safeTime) > 0.02
        ) {
            await new Promise((resolve, reject) => {
                const timeout = setTimeout(() => {
                    cleanup();

                    reject(
                        new Error(
                            "動画フレームの読み込みがタイムアウトしました。"
                        )
                    );
                }, 8000);

                function cleanup() {
                    clearTimeout(timeout);

                    video.removeEventListener(
                        "seeked",
                        onSeeked
                    );

                    video.removeEventListener(
                        "error",
                        onError
                    );
                }

                function onSeeked() {
                    cleanup();
                    resolve();
                }

                function onError() {
                    cleanup();

                    reject(
                        new Error(
                            "動画フレームを読み込めませんでした。"
                        )
                    );
                }

                video.addEventListener(
                    "seeked",
                    onSeeked,
                    { once: true }
                );

                video.addEventListener(
                    "error",
                    onError,
                    { once: true }
                );

                video.currentTime = safeTime;
            });
        }

        return detectVaultBox(video);
    }

    // 検出結果を映像上に表示
    function drawVaultBoxDetection(canvas, result) {
        if (!canvas || !result || !result.detected) {
            return;
        }

        const ctx = canvas.getContext("2d");

        if (!ctx) return;

        const videoWidth = canvas.width;
        const videoHeight = canvas.height;

        const x =
            result.normalized.x * videoWidth;

        const y =
            result.normalized.y * videoHeight;

        const w =
            result.normalized.width * videoWidth;

        const h =
            result.normalized.height * videoHeight;

        ctx.save();

        ctx.strokeStyle = "#00E676";

        ctx.lineWidth = Math.max(
            3,
            videoWidth / 250
        );

        ctx.strokeRect(x, y, w, h);

        ctx.fillStyle = "#00E676";
        ctx.font = "bold 18px sans-serif";

        ctx.fillText(
            "跳び箱 天板候補",
            x,
            Math.max(22, y - 8)
        );

        ctx.restore();
    }

    // 既存プログラムとの接続
    window.detectVaultBox = detectVaultBox;

    window.detectVaultBoxAtTime =
        detectVaultBoxAtTime;

    window.drawVaultBoxDetection =
        drawVaultBoxDetection;

    console.log(
        "vaultDetector.js Ver" +
        VERSION +
        " 読み込み成功"
    );

})();
