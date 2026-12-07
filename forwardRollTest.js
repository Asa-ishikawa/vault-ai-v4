
/* =========================================================
   forwardRollTest.js Ver1.6
   台上前転・詳細座標／膝角度診断

   Ver1.5 追加点
   ・回転区間の膝角度詳細診断
   ・最小膝角度とフレーム番号を表示
   ・左右それぞれの最小膝角度を表示
   ・最小角度から終了時までの伸展量を表示
   ・回転区間の膝角度履歴を一覧表示
   ・既存の腰・脚・手首診断を維持

   注意
   ・採点処理、動作検出処理には変更を加えない
========================================================= */

(function () {
    "use strict";

    function initializeTest() {
        if (document.getElementById("forwardRollTestBtn")) return;

        const detectButton = document.getElementById("detectBtn");
        if (!detectButton) return;

        const button = document.createElement("button");
        button.id = "forwardRollTestBtn";
        button.type = "button";
        button.textContent = "台上前転の詳細診断";
        button.style.cssText =
            "display:block;margin:12px 0;padding:12px 18px;" +
            "background:#2878c8;color:white;border:0;" +
            "border-radius:6px;font-size:15px;cursor:pointer";

        const area = document.createElement("div");
        area.id = "forwardRollTestResult";
        area.style.cssText =
            "margin:12px 0;padding:14px;background:#f3f7fb;" +
            "border:1px solid #cbd8e5;border-radius:8px;" +
            "line-height:1.7;font-size:13px;overflow-wrap:anywhere";

        area.textContent =
            "動画を最後まで解析した後、詳細診断ボタンを押してください。";

        detectButton.insertAdjacentElement("afterend", button);
        button.insertAdjacentElement("afterend", area);

        button.addEventListener("click", function () {
            runTest(area);
        });
    }

    function runTest(area) {
        area.textContent = "診断中です……";

        try {
            if (typeof window.getPoseFrames !== "function") {
                throw new Error("getPoseFrames が見つかりません。");
            }

            if (typeof window.detectForwardRollPhases !== "function") {
                throw new Error("detectForwardRollPhases が見つかりません。");
            }

            const frames = window.getPoseFrames();

            if (!Array.isArray(frames) || !frames.length) {
                throw new Error(
                    "骨格データがありません。先に動画を解析してください。"
                );
            }

            const result = window.detectForwardRollPhases(frames);

            if (!result) {
                throw new Error("検出結果を取得できませんでした。");
            }

            // 現在の骨格データから特徴量を再分析する
            let metricsResult = null;

            if (
                typeof window.analyzeForwardRollMetrics === "function"
            ) {
                metricsResult =
                    window.analyzeForwardRollMetrics(frames, result);
            }

            area.innerHTML = "";

            displayResult(result, area);
            displayKneeDiagnostics(metricsResult, area);
            displayRotationTrace(metricsResult, area);
            displayBodyDiagnostics(frames, result, area);
            displayBodyPassScoreDiagnostics(metricsResult, result, area);

        } catch (error) {
            area.innerHTML =
                "<strong>診断エラー</strong><p>" +
                esc(error.message) + "</p>";
        }
    }

    // -----------------------------------------------------
    // 基本データ取得
    // -----------------------------------------------------

    function getLandmarks(frame) {
        if (!frame) return null;

        if (Array.isArray(frame.landmarks)) {
            return frame.landmarks;
        }

        if (Array.isArray(frame.poseLandmarks)) {
            return frame.poseLandmarks;
        }

        return null;
    }

    function getPoint(frame, index) {
        const landmarks = getLandmarks(frame);

        if (!landmarks || !landmarks[index]) return null;

        const p = landmarks[index];
        const x = Number(p.x);
        const y = Number(p.y);
        const visibility = Number(p.visibility);

        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            return null;
        }

        if (
            Number.isFinite(visibility) &&
            visibility < 0.35
        ) {
            return null;
        }

        return {
            x: x,
            y: y,
            visibility: Number.isFinite(visibility)
                ? visibility
                : 0
        };
    }

    function averagePoints(points) {
        const valid = points.filter(Boolean);

        if (!valid.length) return null;

        return {
            x: valid.reduce((s, p) => s + p.x, 0) / valid.length,
            y: valid.reduce((s, p) => s + p.y, 0) / valid.length
        };
    }

    function getHip(frame) {
        return averagePoints([
            getPoint(frame, 23),
            getPoint(frame, 24)
        ]);
    }

    function getKnees(frame) {
        return [
            getPoint(frame, 25),
            getPoint(frame, 26)
        ].filter(Boolean);
    }

    function getAnkles(frame) {
        return [
            getPoint(frame, 27),
            getPoint(frame, 28)
        ].filter(Boolean);
    }

    function getBox(frame) {
        if (!frame || !frame.vaultBox) return null;

        const b = frame.vaultBox;
        const x = Number(b.x);
        const y = Number(b.y);
        const width = Number(b.width);
        const height = Number(b.height);

        if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            !Number.isFinite(width) ||
            !Number.isFinite(height) ||
            width <= 0 ||
            height <= 0
        ) {
            return null;
        }

        return {
            x: x,
            y: y,
            width: width,
            height: height
        };
    }

    function fmt(value) {
        return Number.isFinite(value)
            ? value.toFixed(3)
            : "-";
    }

    function fmtAngle(value) {
        return Number.isFinite(value)
            ? value.toFixed(1) + "°"
            : "-";
    }

    function cell(value) {
        return "<td style='border:1px solid #ccc;padding:4px;white-space:nowrap'>" +
            esc(String(value)) +
            "</td>";
    }

    function tableStart(headers) {
        let html =
            "<div style='overflow-x:auto'><table " +
            "style='border-collapse:collapse;background:white;font-size:11px'>";

        html += "<tr style='background:#e3ebf4'>";

        headers.forEach(function (h) {
            html +=
                "<th style='border:1px solid #ccc;padding:4px'>" +
                esc(h) +
                "</th>";
        });

        return html + "</tr>";
    }

    function valueOrDash(value) {
        return Number.isFinite(value) ? value : "-";
    }

    // -----------------------------------------------------
    // ③ 膝角度の詳細診断 Ver1.5
    // -----------------------------------------------------

    function displayKneeDiagnostics(metricsResult, area) {
        let html =
            "<hr><h3>③ 回転姿勢・膝角度詳細診断 Ver1.5</h3>";

        if (
            !metricsResult ||
            metricsResult.success !== true ||
            !metricsResult.metrics ||
            !metricsResult.metrics.rotation
        ) {
            html +=
                "<p style='padding:10px;background:#fff3e8;border-radius:6px'>" +
                "膝角度の分析結果を取得できませんでした。</p>";

            area.insertAdjacentHTML("beforeend", html);
            return;
        }

        const rotation = metricsResult.metrics.rotation;

        html +=
            "<p>分析プログラム：forwardRollMetrics.js Ver" +
            esc(metricsResult.version) +
            "</p>";

        html +=
            "<div style='padding:10px;background:white;border:1px solid #ccd6e0;border-radius:6px'>";

        html += "<strong>回転区間</strong><br>";

        html +=
            "回転開始：" +
            (rotation.start && rotation.start.detected
                ? "Frame " + esc(rotation.start.frame)
                : "未検出") +
            "<br>";

        html +=
            "回転終了：" +
            (rotation.end && rotation.end.detected
                ? "Frame " + esc(rotation.end.frame)
                : "未検出") +
            "<br>";

        html +=
            "体幹角度変化：" +
            fmtAngle(rotation.trunkAngleChange) +
            "<br>";

        html +=
            "膝角度を取得できたフレーム数：" +
            esc(rotation.validKneeFrameCount ?? 0) +
            "<br>";

        html +=
            "左膝取得数：" +
            esc(rotation.leftKneeFrameCount ?? 0) +
            " / 右膝取得数：" +
            esc(rotation.rightKneeFrameCount ?? 0);

        html += "</div>";

        html +=
            "<div style='margin-top:10px;padding:10px;background:white;border:1px solid #ccd6e0;border-radius:6px'>";

        html += "<strong>最も膝が曲がった瞬間</strong><br>";

        html +=
            "左右平均の最小角度：" +
            fmtAngle(rotation.minimumKneeAngle) +
            "<br>";

        html +=
            "該当フレーム：" +
            (Number.isFinite(rotation.minimumKneeAngleFrame)
                ? "Frame " + esc(rotation.minimumKneeAngleFrame)
                : "未取得") +
            "<br>";

        html +=
            "左膝の最小角度：" +
            fmtAngle(rotation.minimumLeftKneeAngle) +
            "（Frame " +
            esc(valueOrDash(rotation.minimumLeftKneeAngleFrame)) +
            "）<br>";

        html +=
            "右膝の最小角度：" +
            fmtAngle(rotation.minimumRightKneeAngle) +
            "（Frame " +
            esc(valueOrDash(rotation.minimumRightKneeAngleFrame)) +
            "）";

        html += "</div>";

        html +=
            "<div style='margin-top:10px;padding:10px;background:white;border:1px solid #ccd6e0;border-radius:6px'>";

        html += "<strong>膝の伸展量</strong><br>";

        html +=
            "左右平均の伸展量：" +
            fmtAngle(rotation.kneeExtensionFromMinimum) +
            "<br>";

        html +=
            "左膝の伸展量：" +
            fmtAngle(rotation.leftKneeExtensionFromMinimum) +
            "<br>";

        html +=
            "右膝の伸展量：" +
            fmtAngle(rotation.rightKneeExtensionFromMinimum);

        html += "</div>";

        const history = Array.isArray(rotation.kneeAngleHistory)
            ? rotation.kneeAngleHistory
            : [];

        html += "<p><strong>回転区間の膝角度履歴</strong></p>";

        if (!history.length) {
            html +=
                "<p>膝角度を取得できたフレームがありません。</p>";
        } else {
            html += tableStart([
                "Frame",
                "左右平均",
                "左膝",
                "右膝"
            ]);

            history.forEach(function (item) {
                const isMinimum =
                    item.index === rotation.minimumKneeAngleIndex;

                html +=
                    "<tr" +
                    (isMinimum
                        ? " style='background:#fff0cf;font-weight:bold'"
                        : "") +
                    ">";

                html += cell(item.frame);
                html += cell(fmtAngle(item.average));
                html += cell(fmtAngle(item.left));
                html += cell(fmtAngle(item.right));

                html += "</tr>";
            });

            html += "</table></div>";

            html +=
                "<p style='font-size:12px;color:#555'>" +
                "黄色の行は左右平均の膝角度が最小になったフレームです。" +
                "</p>";
        }

        html +=
            "<p style='font-size:12px;color:#555'>" +
            "※膝角度は骨格点から算出した2次元の推定値です。" +
            "体の向きや骨格検出のずれによって数値が変わるため、動画と照合してください。" +
            "</p>";

        area.insertAdjacentHTML("beforeend", html);
    }


    // -----------------------------------------------------
    // 回転区間・全体角度診断 Ver1.6
    // -----------------------------------------------------

    function displayRotationTrace(metricsResult, area) {

        let html =
            "<hr><h3>回転区間・全体角度診断 Ver1.6</h3>";

        const trace =
            metricsResult &&
            metricsResult.rotationTrace;

        if (
            !trace ||
            trace.available !== true ||
            !Array.isArray(trace.history)
        ) {
            html +=
                "<p>回転区間の全体診断データを取得できませんでした。</p>";

            area.insertAdjacentHTML("beforeend", html);
            return;
        }

        html +=
            "<p>診断範囲：Frame " +
            esc(trace.startFrame) +
            " ～ Frame " +
            esc(trace.endFrame) +
            "（" +
            esc(trace.endReason) +
            "）</p>";

        html +=
            "<p>着手時の体幹角度：" +
            fmtAngle(trace.baseTrunkAngle) +
            "</p>";

        html +=
            "<p><strong>フレーム別・体幹角度と膝角度</strong></p>";

        html += tableStart([
            "Frame",
            "体幹角度",
            "着手時からの変化",
            "膝平均",
            "左膝",
            "右膝"
        ]);

        trace.history.forEach(function (item) {

            const isCurrentRotationEnd =
                metricsResult.metrics &&
                metricsResult.metrics.rotation &&
                metricsResult.metrics.rotation.end &&
                metricsResult.metrics.rotation.end.detected &&
                item.index ===
                    metricsResult.metrics.rotation.end.index;

            html +=
                "<tr" +
                (isCurrentRotationEnd
                    ? " style='background:#fff0cf;font-weight:bold'"
                    : "") +
                ">";

            html += cell(item.frame);
            html += cell(fmtAngle(item.trunkAngle));
            html += cell(fmtAngle(item.trunkAngleChange));
            html += cell(fmtAngle(item.kneeAverage));
            html += cell(fmtAngle(item.leftKnee));
            html += cell(fmtAngle(item.rightKnee));

            html += "</tr>";
        });

        html += "</table></div>";

        html +=
            "<p style='font-size:12px;color:#555'>" +
            "黄色の行は、現在の動作検出で選ばれた回転終了候補です。" +
            "この診断は終了候補の妥当性を確認するためのもので、" +
            "動作検出や採点結果は変更しません。" +
            "</p>";

        area.insertAdjacentHTML("beforeend", html);
    }


    // -----------------------------------------------------
    // 腰・脚の通過詳細診断
    // -----------------------------------------------------

    function displayBodyDiagnostics(frames, result, area) {
        const events = result.detected || {};
        const hand = events.handContact || {};
        const landing = events.landing || {};

        let start = hand.detected
            ? Number(hand.frame) + 1
            : 0;

        let end = landing.detected
            ? Number(landing.frame)
            : frames.length - 1;

        if (!Number.isFinite(start)) start = 0;
        if (!Number.isFinite(end)) end = frames.length - 1;

        start = Math.max(0, start);
        end = Math.min(frames.length - 1, end);

        let html =
            "<hr><h3>腰・脚の通過 フレーム別詳細診断 Ver1.5</h3>";

        html +=
            "<p>診断対象：Frame " +
            start +
            " ～ Frame " +
            end +
            "</p>";

        html +=
            "<p>以下は診断用の参考範囲です。実際の検出条件と完全に一致するとは限りません。</p>";

        const rows = [];

        const counts = {
            noBox: 0,
            noHip: 0,
            horizontal: 0,
            vertical: 0,
            noLeg: 0,
            inRange: 0
        };

        for (let i = start; i <= end; i++) {
            const frame = frames[i];
            const hip = getHip(frame);
            const box = getBox(frame);
            const knees = getKnees(frame);
            const ankles = getAnkles(frame);
            const legs = knees.concat(ankles);

            let relativeX = NaN;
            let relativeY = NaN;
            let reason = "";

            if (!box) {
                reason = "跳び箱データなし";
                counts.noBox++;
            } else if (!hip) {
                reason = "腰データなし";
                counts.noHip++;
            } else {
                relativeX = (hip.x - box.x) / box.width;
                relativeY = (hip.y - box.y) / box.height;

                const horizontalInside =
                    relativeX >= -0.30 &&
                    relativeX <= 2.10;

                const verticalInside =
                    relativeY >= -0.75 &&
                    relativeY <= 0.75;

                if (!horizontalInside) {
                    reason = "左右範囲外";
                    counts.horizontal++;
                } else if (!verticalInside) {
                    reason = "上下範囲外";
                    counts.vertical++;
                } else if (!legs.length) {
                    reason = "膝・足首データなし";
                    counts.noLeg++;
                } else {
                    const legsAboveHip = legs.some(
                        p => p.y < hip.y + 0.08
                    );

                    reason = legsAboveHip
                        ? "位置条件OK・脚条件OK"
                        : "脚が腰より上にない";

                    counts.inRange++;
                }
            }

            rows.push({
                frame: i,
                hip: hip,
                box: box,
                knees: knees,
                ankles: ankles,
                rx: relativeX,
                ry: relativeY,
                reason: reason
            });
        }

        html +=
            "<div style='padding:10px;background:white;border:1px solid #ccd6e0;border-radius:6px'>";

        html += "<strong>除外理由の集計</strong><ul>";

        html +=
            "<li>跳び箱データなし：" +
            counts.noBox +
            "フレーム</li>";

        html +=
            "<li>腰データなし：" +
            counts.noHip +
            "フレーム</li>";

        html +=
            "<li>左右範囲外：" +
            counts.horizontal +
            "フレーム</li>";

        html +=
            "<li>上下範囲外：" +
            counts.vertical +
            "フレーム</li>";

        html +=
            "<li>膝・足首データなし：" +
            counts.noLeg +
            "フレーム</li>";

        html +=
            "<li>位置条件を通過：" +
            counts.inRange +
            "フレーム</li>";

        html += "</ul></div>";

        html += "<p><strong>フレームごとの座標一覧</strong></p>";

        html += tableStart([
            "Frame",
            "腰X",
            "腰Y",
            "箱X",
            "箱Y",
            "箱幅",
            "相対X",
            "相対Y",
            "膝数",
            "足首数",
            "判定・除外理由"
        ]);

        rows.forEach(function (r) {
            html += "<tr>";
            html += cell(r.frame);
            html += cell(r.hip ? fmt(r.hip.x) : "-");
            html += cell(r.hip ? fmt(r.hip.y) : "-");
            html += cell(r.box ? fmt(r.box.x) : "-");
            html += cell(r.box ? fmt(r.box.y) : "-");
            html += cell(r.box ? fmt(r.box.width) : "-");
            html += cell(fmt(r.rx));
            html += cell(fmt(r.ry));
            html += cell(r.knees.length);
            html += cell(r.ankles.length);
            html += cell(r.reason);
            html += "</tr>";
        });

        html += "</table></div>";

        html +=
            "<p style='font-size:12px;color:#555'>" +
            "相対X=(腰X－箱X)÷箱幅、相対Y=(腰Y－箱Y)÷箱高さ。" +
            "診断用の参考範囲は相対Xが-0.30～2.10、相対Yが-0.75～0.75です。" +
            "</p>";

        area.insertAdjacentHTML("beforeend", html);
    }

    // -----------------------------------------------------
    // 手首・跳び箱の座標診断
    // -----------------------------------------------------

    function displayWristDiagnostics(frames, area) {
        let html = "<hr><h3>手首・跳び箱の座標診断</h3>";

        const sides = [
            { name: "左手首", index: 15 },
            { name: "右手首", index: 16 }
        ];

        sides.forEach(function (side) {
            let count = 0;
            const rows = [];

            frames.forEach(function (frame, i) {
                const wrist = getPoint(frame, side.index);
                const box = getBox(frame);

                if (!wrist || !box) return;

                count++;

                if (rows.length < 20) {
                    rows.push({
                        frame: i,
                        wrist: wrist,
                        box: box,
                        rx: (wrist.x - box.x) / box.width,
                        ry: (wrist.y - box.y) / box.height
                    });
                }
            });

            html +=
                "<h4>" +
                side.name +
                "（跳び箱同時検出 " +
                count +
                "フレーム）</h4>";

            if (!rows.length) {
                html +=
                    "<p>同時に取得できたフレームがありません。</p>";
                return;
            }

            html += tableStart([
                "Frame",
                "手X",
                "手Y",
                "Visibility",
                "箱X",
                "箱Y",
                "箱幅",
                "箱高",
                "相対X",
                "相対Y"
            ]);

            rows.forEach(function (r) {
                html += "<tr>";
                html += cell(r.frame);
                html += cell(fmt(r.wrist.x));
                html += cell(fmt(r.wrist.y));
                html += cell(fmt(r.wrist.visibility));
                html += cell(fmt(r.box.x));
                html += cell(fmt(r.box.y));
                html += cell(fmt(r.box.width));
                html += cell(fmt(r.box.height));
                html += cell(fmt(r.rx));
                html += cell(fmt(r.ry));
                html += "</tr>";
            });

            html += "</table></div>";
        });

        area.insertAdjacentHTML("beforeend", html);
    }

    // -----------------------------------------------------
    // 動作検出結果
    // -----------------------------------------------------

    function displayResult(result, area) {
        const events = result.detected || {};

        const labels = [
            ["takeOff", "踏切"],
            ["handContact", "着手"],
            ["rotationStart", "回転開始"],
            ["rotationEnd", "回転終了"],
            ["bodyPass", "腰・脚の通過"],
            ["landing", "着地"]
        ];

        let html = "<h3>台上前転・動作検出結果</h3>";

        html +=
            "<p><strong>処理結果：</strong>" +
            esc(result.message || "結果なし") +
            "</p>";

        html +=
            "<p><strong>解析フレーム数：</strong>" +
            esc(result.frameCount || 0) +
            "</p><hr>";

        labels.forEach(function (item) {
            const e = events[item[0]] || {};

            html +=
                "<div style='margin:8px 0;padding:8px;background:white;border-radius:5px'>";

            html += "<strong>" + item[1] + "</strong><br>";

            html +=
                "検出：" +
                (e.detected ? "あり" : "なし") +
                "<br>";

            if (e.detected) {
                html +=
                    "フレーム：" +
                    esc(e.frame) +
                    "<br>";

                html +=
                    "信頼度：" +
                    esc(e.confidence) +
                    "<br>";
            }

            html +=
                "理由：" +
                esc(e.reason || "記載なし");

            html += "</div>";
        });

        const d = result.diagnostics || {};

        html += "<hr><strong>データ診断</strong>";

        html +=
            "<p>跳び箱検出：" +
            (d.vaultDetected ? "あり" : "不足") +
            "<br>";

        html +=
            "跳び箱検出フレーム数：" +
            esc(d.vaultFrameCount || 0) +
            "<br>";

        html +=
            "腰の検出フレーム数：" +
            esc(d.hipFrameCount || 0) +
            "</p>";

        const body = events.bodyPass || {};

        const candidateCount =
            d.bodyPassCandidateCount !== undefined
                ? d.bodyPassCandidateCount
                : body.candidateCount;

        const bestScore =
            d.bodyPassBestScore !== undefined
                ? d.bodyPassBestScore
                : body.bestScore;

        html += "<hr><strong>腰・脚の通過 詳細診断</strong>";

        html +=
            "<p>通過候補数：" +
            (candidateCount !== undefined
                ? esc(candidateCount)
                : "未取得") +
            "<br>最高信頼度：" +
            (Number.isFinite(Number(bestScore))
                ? Number(bestScore).toFixed(3)
                : "未取得") +
            "</p>";

        const candidates = Array.isArray(body.candidates)
            ? body.candidates
            : [];

        if (candidates.length) {
            html += "<strong>通過候補フレーム一覧</strong><ul>";

            candidates.forEach(function (c) {
                html +=
                    "<li>Frame " +
                    esc(c.frame) +
                    " / 信頼度 " +
                    esc(
                        Number.isFinite(Number(c.score))
                            ? Number(c.score).toFixed(3)
                            : "-"
                    ) +
                    "</li>";
            });

            html += "</ul>";
        } else {
            html += "<p>候補フレーム一覧はありません。</p>";
        }

        const handCandidates = result.handCandidates || [];

        html += "<hr><strong>着手候補一覧</strong>";

        if (handCandidates.length) {
            html += "<ul>";

            handCandidates.forEach(function (c) {
                html +=
                    "<li>Frame " +
                    esc(c.frame) +
                    " / " +
                    esc(c.side) +
                    " / " +
                    esc(c.contactArea) +
                    " / 信頼度 " +
                    esc(c.confidence) +
                    "</li>";
            });

            html += "</ul>";
        } else {
            html += "<p>着手候補はありません。</p>";
        }

        if (
            Array.isArray(result.warnings) &&
            result.warnings.length
        ) {
            html += "<hr><strong>確認事項</strong><ul>";

            result.warnings.forEach(function (w) {
                html += "<li>" + esc(w) + "</li>";
            });

            html += "</ul>";
        }

        html +=
            "<p style='color:#a33;font-weight:bold'>" +
            "※この結果は動作候補です。実際の接触や安全性を確定するものではありません。教師が動画を確認してください。" +
            "</p>";

        area.innerHTML = html;
    }

    function esc(value) {
        return String(
            value === undefined || value === null
                ? "-"
                : value
        )
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            initializeTest
        );
    } else {
        initializeTest();
    }


// ========================================
// ④ 腰・脚の通過：実際の採点数値を表示
// Ver1.6
// ========================================
function displayBodyPassScoreDiagnostics(metricsResult, phaseResult, area) {
    if (!metricsResult || !metricsResult.metrics || !area) {
        return;
    }

    const bodyPass = metricsResult.metrics.bodyPass;

    if (!bodyPass) {
        return;
    }

    const getY = (point) => {
        if (!point || typeof point.y !== "number") {
            return null;
        }
        return point.y;
    };

    const hipY = getY(bodyPass.hipRelativeToBox);
    const kneeY = getY(bodyPass.kneeRelativeToBox);
    const ankleY = getY(bodyPass.ankleRelativeToBox);

    const isAbove = (value) => value !== null && value < 0;

    const formatValue = (value) => {
        return value === null ? "取得できず" : value.toFixed(3);
    };

    const judge = (value) => {
        if (value === null) return "判定不能";
        return isAbove(value) ? "上端より上" : "上端より下";
    };

    const detectedEvent =
        phaseResult &&
        phaseResult.detected &&
        phaseResult.detected.bodyPass
            ? phaseResult.detected.bodyPass
            : null;

    const frameNumber = detectedEvent
        ? (detectedEvent.frame ?? detectedEvent.index ?? "不明")
        : "不明";

    const panel = document.createElement("div");

    panel.style.marginTop = "12px";
    panel.style.padding = "12px";
    panel.style.border = "2px solid #d97706";
    panel.style.borderRadius = "8px";
    panel.style.background = "#fff7ed";
    panel.style.color = "#333";
    panel.style.lineHeight = "1.7";

    panel.innerHTML = `
        <h3 style="margin:0 0 8px;">
            ④ 腰・脚の通過：採点実数値診断
        </h3>

        <p style="margin:4px 0;">
            採点対象フレーム：Frame ${frameNumber}
        </p>

        <p style="margin:4px 0;">
            腰：${formatValue(hipY)}
            ／ ${judge(hipY)}
        </p>

        <p style="margin:4px 0;">
            膝：${formatValue(kneeY)}
            ／ ${judge(kneeY)}
        </p>

        <p style="margin:4px 0;">
            足首：${formatValue(ankleY)}
            ／ ${judge(ankleY)}
        </p>

        <hr style="border:0;border-top:1px solid #e5c49a;">

        <p style="margin:4px 0;">
            採点条件：相対Yが 0 未満なら「跳び箱上端より上」
        </p>

        <p style="margin:4px 0;">
            腰：${isAbove(hipY) ? "○" : "×"}
            ／ 膝：${isAbove(kneeY) ? "○" : "×"}
            ／ 足首：${isAbove(ankleY) ? "○" : "×"}
        </p>
    `;

    area.appendChild(panel);
}


})();
