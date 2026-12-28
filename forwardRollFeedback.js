
/*
 * forwardRollFeedback.js
 * 台上前転専用 AI評価コメント・動作特徴量表示
 * Ver2.1
 *
 * Ver2.1 追加機能
 * ・踏切候補の検出状況を画面に表示
 * ・踏切候補フレーム番号を表示
 * ・踏切前後の動作判定情報を表示
 * ・踏切検出失敗時の診断情報を表示
 * ・既存の評価表示と特徴量表示を維持
 */

(function () {
    "use strict";

    const VERSION = "2.1";

    const ITEMS = [
        { key: "takeOff", label: "① 踏切" },
        { key: "handContact", label: "② 着手" },
        { key: "rotation", label: "③ 回転姿勢" },
        { key: "bodyPass", label: "④ 腰・脚の通過" },
        { key: "landing", label: "⑤ 着地" }
    ];

    const METRIC_FIELDS = {
        takeOff: [
            ["footSeparation", "左右の足首間距離"],
            ["footSeparationRelativeToBox", "足首間距離（箱幅比）"],
            ["ankleRise", "足首の上昇量"],
            ["hipRise", "腰の上昇量"],
            ["kneeAngles", "左右の膝角度"]
        ],

        handContact: [
            ["leftWrist", "左手首の箱に対する位置"],
            ["rightWrist", "右手首の箱に対する位置"],
            ["wristDistance", "左右手首間距離"],
            ["wristDistanceRelativeToBox", "手首間距離（箱幅比）"],
            ["leftRightPositionDifference", "左右の手首位置の差"],
            ["bothWristsVisible", "両手首の検出"]
        ],

        rotation: [
            ["trunkAngleStart", "回転開始時の体幹角度"],
            ["trunkAngleEnd", "回転終了時の体幹角度"],
            ["trunkAngleChange", "体幹角度の変化"],
            ["shoulderHipDistanceStart", "開始時の肩・腰間距離"],
            ["shoulderHipDistanceEnd", "終了時の肩・腰間距離"],
            ["kneeAnglesStart", "開始時の膝角度"],
            ["kneeAnglesEnd", "終了時の膝角度"],
            ["measuredFrameCount", "測定フレーム数"]
        ],

        bodyPass: [
            ["hipRelativeToBox", "腰の箱に対する位置"],
            ["kneeRelativeToBox", "膝の箱に対する位置"],
            ["ankleRelativeToBox", "足首の箱に対する位置"],
            ["leftKneeRelativeToBox", "左膝の位置"],
            ["rightKneeRelativeToBox", "右膝の位置"],
            ["leftAnkleRelativeToBox", "左足首の位置"],
            ["rightAnkleRelativeToBox", "右足首の位置"],
            ["kneeAngles", "左右の膝角度"]
        ],

        landing: [
            ["bothAnklesVisible", "両足首の検出"],
            ["ankleSeparation", "左右足首間距離"],
            ["ankleMovementAfterCandidate", "着地候補後の足首移動量"],
            ["hipMovementAfterCandidate", "着地候補後の腰移動量"],
            ["trunkAngle", "体幹角度"],
            ["kneeAngles", "左右の膝角度"]
        ]
    };

    // --------------------------------------------------------
    // 基本表示処理
    // --------------------------------------------------------

    function createElement(tag, text, className) {
        const element = document.createElement(tag);

        if (text !== undefined && text !== null) {
            element.textContent = String(text);
        }

        if (className) {
            element.className = className;
        }

        return element;
    }

    function formatValue(value) {
        if (value === null || value === undefined) {
            return "取得できませんでした";
        }

        if (typeof value === "boolean") {
            return value ? "はい" : "いいえ";
        }

        if (typeof value === "object") {
            return JSON.stringify(value, null, 2);
        }

        return String(value);
    }

    function addTextRow(target, label, value) {
        const row = createElement("p");

        row.style.cssText =
            "margin:5px 0;font-size:13px;line-height:1.6;";

        row.textContent =
            label + "：" + formatValue(value);

        target.appendChild(row);
    }

    function getItemStatus(item) {
        if (!item || item.score === null || item.score === undefined) {
            return "判定不能";
        }

        return "暫定 " + item.score + " / 2 点";
    }

    function getConfidence(item) {
        if (!item || typeof item.confidence !== "number") {
            return "";
        }

        return "検出信頼度：" +
            Math.round(item.confidence * 100) + "%";
    }

    // --------------------------------------------------------
    // 診断情報の表示
    // --------------------------------------------------------

    function addDiagnosticBlock(target, title, value) {
        const wrapper = createElement("div");

        wrapper.style.cssText =
            "margin:8px 0;padding:9px;" +
            "background:#ffffff;border:1px solid #d6deea;" +
            "border-radius:5px;";

        wrapper.appendChild(
            createElement("strong", title)
        );

        const content = createElement("pre");

        content.style.cssText =
            "white-space:pre-wrap;word-break:break-word;" +
            "font-size:12px;line-height:1.5;" +
            "margin:7px 0 0;";

        content.textContent = formatValue(value);

        wrapper.appendChild(content);
        target.appendChild(wrapper);
    }

    function showTakeOffDiagnostics(target, phase) {
       const section = createElement("section");
section.id = "takeOffDiagnostics";

        section.style.cssText =
            "margin-top:18px;padding:12px;" +
            "border:1px solid #d6a84b;border-radius:8px;" +
            "background:#fffaf0;";

        section.appendChild(
            createElement("h3", "踏切検出・詳細診断")
        );

        if (!phase) {
            section.appendChild(
                createElement(
                    "p",
                    "フェーズ判定データが渡されていません。"
                )
            );

            target.appendChild(section);
            return;
        }

        addTextRow(
            section,
            "フェーズ判定バージョン",
            phase.version
        );

        const detected = phase.detected || {};
        const diagnostics = phase.diagnostics || {};
        const takeOff = detected.takeOff || {};

        addTextRow(
            section,
            "踏切イベント検出",
            takeOff.detected === true ? "検出あり" : "検出なし"
        );

        addTextRow(
            section,
            "踏切イベントのフレーム",
            takeOff.frame
        );

        addTextRow(
            section,
            "踏切イベントの配列インデックス",
            takeOff.index
        );

        addTextRow(
            section,
            "踏切イベントの信頼度",
            takeOff.confidence
        );

        addTextRow(
            section,
            "最良の踏切候補インデックス",
            diagnostics.takeOffCandidateIndex
        );

        addTextRow(
            section,
            "最良の踏切候補スコア",
            diagnostics.takeOffCandidateScore
        );

        addTextRow(
            section,
            "踏切前の沈み込み検出",
            diagnostics.sinkingDetected
        );

        addTextRow(
            section,
            "腰の分析フレーム数",
            diagnostics.hipFrameCount
        );

        if (diagnostics.takeOffSignals !== undefined) {
            addDiagnosticBlock(
                section,
                "踏切の動作シグナル",
                diagnostics.takeOffSignals
            );
        }

        if (
            Array.isArray(diagnostics.takeOffDiagnostics)
        ) {
            addDiagnosticBlock(
                section,
                "踏切候補の詳細一覧",
                diagnostics.takeOffDiagnostics
            );
        }

if (
    Array.isArray(diagnostics.bodyPassDiagnostics)
) {
    addDiagnosticBlock(
        section,
        "腰・脚の通過候補・詳細診断",
        diagnostics.bodyPassDiagnostics
    );
}

addTextRow(
    section,
    "腰・脚の通過・検索開始インデックス",
    diagnostics.bodyPassSearchStartIndex
);

addTextRow(
    section,
    "腰・脚の通過・検索終了インデックス",
    diagnostics.bodyPassSearchEndIndex
);

        if (
            takeOff.detected !== true &&
            diagnostics.takeOffCandidateIndex === undefined
        ) {
            section.appendChild(
                createElement(
                    "p",
                    "踏切候補の詳細情報がありません。フェーズ判定側の診断情報を確認する必要があります。"
                )
            );
        }

        section.appendChild(
            createElement(
                "p",
                "※候補スコアや検出情報は、動作を分析するための参考値です。実際の踏切動作は動画で確認してください。"
            )
        );

        target.appendChild(section);
    }

    // --------------------------------------------------------
    // 動作特徴量の表示
    // --------------------------------------------------------

    function showMetrics(target, metricsResult) {
        const section = createElement("section");

        section.style.cssText =
            "margin-top:18px;padding:12px;" +
            "border:1px solid #b8cde5;border-radius:8px;";

        section.appendChild(
            createElement("h3", "動作特徴量分析結果")
        );

        if (!metricsResult) {
            section.appendChild(
                createElement(
                    "p",
                    "特徴量分析結果が渡されていません。"
                )
            );

            target.appendChild(section);
            return;
        }

        if (metricsResult.success !== true) {
            section.appendChild(
                createElement(
                    "p",
                    metricsResult.message ||
                    "特徴量を取得できませんでした。"
                )
            );

            target.appendChild(section);
            return;
        }

        section.appendChild(
            createElement(
                "p",
                "特徴量取得項目：" +
                metricsResult.availableCount + " / " +
                metricsResult.totalItems + " 項目"
            )
        );

        section.appendChild(
            createElement(
                "p",
                "解析フレーム数：" + metricsResult.frameCount
            )
        );

        ITEMS.forEach(function (definition) {
            const metric = metricsResult.metrics &&
                metricsResult.metrics[definition.key];

            const card = createElement("div");

            card.style.cssText =
                "margin:10px 0;padding:10px;" +
                "background:#f5f8fc;border-radius:6px;";

            card.appendChild(
                createElement("strong", definition.label)
            );

            if (!metric || metric.available !== true) {
                card.appendChild(
                    createElement(
                        "p",
                        metric && metric.reason
                            ? metric.reason
                            : "特徴量を取得できませんでした。"
                    )
                );

                section.appendChild(card);
                return;
            }

            const fields = METRIC_FIELDS[definition.key] || [];

            fields.forEach(function (field) {
                const key = field[0];
                const label = field[1];

                const row = createElement("p");

                row.style.cssText =
                    "margin:5px 0;font-size:13px;";

                row.textContent =
                    label + "：" + formatValue(metric[key]);

                card.appendChild(row);
            });

            if (metric.reason) {
                const reason = createElement(
                    "p",
                    "分析メモ：" + metric.reason
                );

                reason.style.cssText =
                    "font-size:12px;color:#555;";

                card.appendChild(reason);
            }

            section.appendChild(card);
        });

        if (
            Array.isArray(metricsResult.warnings) &&
            metricsResult.warnings.length > 0
        ) {
            section.appendChild(
                createElement("h4", "特徴量分析の注意")
            );

            const list = createElement("ul");

            metricsResult.warnings.forEach(function (warning) {
                list.appendChild(
                    createElement("li", warning)
                );
            });

            section.appendChild(list);
        }

        target.appendChild(section);
    }

    // --------------------------------------------------------
    // 評価結果の表示
    // --------------------------------------------------------

    function showForwardRollFeedback(result) {
        const target = document.getElementById("feedback");

        if (!target) {
            console.error("feedback表示欄が見つかりません。");
            return;
        }

        target.replaceChildren();

        if (!result || !result.details) {
            target.appendChild(
                createElement(
                    "p",
                    "台上前転の評価結果を取得できませんでした。"
                )
            );

            return;
        }

        target.appendChild(
            createElement("h3", "台上前転 AI評価結果")
        );

        const judgedCount = Number(result.judgedCount) || 0;
        const unknownCount = Number(result.unknownCount) || 0;
        const score = Number(result.score) || 0;

        const summary = createElement("div");

        summary.style.cssText =
            "margin:10px 0;padding:12px;" +
            "background:#eef5ff;border-radius:8px;";

        if (
            result.isComplete === true &&
            typeof result.fullScore === "number"
        ) {
            summary.appendChild(
                createElement(
                    "h3",
                    "暫定Dスコア：" + result.fullScore + " / 10 点"
                )
            );

            summary.appendChild(
                createElement("p", "5項目すべてを判定しました。")
            );
        } else {
            summary.appendChild(
                createElement(
                    "h3",
                    "暫定評価：" + score + " / " +
                    (Number(result.maxScore) || 0) + " 点"
                )
            );

            summary.appendChild(
                createElement(
                    "p",
                    judgedCount + "項目判定 ／ " +
                    unknownCount + "項目判定不能"
                )
            );

            summary.appendChild(
                createElement(
                    "p",
                    "判定不能の項目は点数に含めず、教師による確認が必要です。"
                )
            );
        }

        target.appendChild(summary);

        target.appendChild(
            createElement("h4", "項目別の検出結果")
        );

        const list = createElement("div");

        ITEMS.forEach(function (definition) {
            const item = result.details[definition.key];

            const card = createElement("div");

            card.style.cssText =
                "margin:8px 0;padding:10px;" +
                "border:1px solid #ddd;border-radius:8px;";

            card.appendChild(
                createElement("strong", definition.label)
            );

            card.appendChild(
                createElement("p", getItemStatus(item))
            );

            const confidence = getConfidence(item);

            if (confidence) {
                card.appendChild(
                    createElement("small", confidence)
                );
            }

            if (item && item.reason) {
                card.appendChild(
                    createElement("p", item.reason)
                );
            }

            list.appendChild(card);
        });

        target.appendChild(list);

        // 踏切の詳細診断を追加
        showTakeOffDiagnostics(target, result.phase);

        // 動作特徴量を追加表示
        showMetrics(target, result.metrics);

        if (
            Array.isArray(result.warnings) &&
            result.warnings.length > 0
        ) {
            target.appendChild(
                createElement("h4", "検出時の注意")
            );

            const warningList = createElement("ul");

            result.warnings.forEach(function (warning) {
                warningList.appendChild(
                    createElement("li", warning)
                );
            });

            target.appendChild(warningList);
        }

        const note = createElement(
            "p",
            "※特徴量は骨格位置から算出した測定値です。" +
            "実際の接触、支持力、奥行き方向の動き、技の完成度を" +
            "数値だけで確定することはできません。" +
            "最終的な評価は教師が動画を確認して判断してください。"
        );

        note.style.cssText =
            "margin-top:15px;padding:10px;" +
            "background:#fff3cd;border-radius:8px;" +
            "font-size:13px;line-height:1.7;";

        target.appendChild(note);
    }

    // --------------------------------------------------------
    // クリア
    // --------------------------------------------------------

    function clearForwardRollFeedback() {
        const target = document.getElementById("feedback");

        if (target) {
            target.textContent =
                "台上前転の解析結果がここに表示されます。";
        }
    }

    // --------------------------------------------------------
    // 外部公開
    // --------------------------------------------------------

    window.showForwardRollFeedback =
        showForwardRollFeedback;

    window.clearForwardRollFeedback =
        clearForwardRollFeedback;

    window.FORWARD_ROLL_FEEDBACK_VERSION =
        VERSION;

    console.log(
        "forwardRollFeedback.js Ver" +
        VERSION +
        " 読み込み成功"
    );

})();
