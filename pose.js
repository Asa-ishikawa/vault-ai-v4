
// ============================================================
// 跳び箱AI採点システム
// pose.js Ver9.3
//
// 修正内容
// ・showSelectedHandFrameTime() の欠落を修正
// ・重複していたPose初期化処理を削除
// ・採点用Poseの初期化完了を待ってから解析開始
// ・初回MediaPipe送信のタイムアウトを60秒に変更
// ・2フレーム目以降は20秒のタイムアウト
// ・採点用Poseと表示用Poseを分離
// ・解析専用動画と固定Canvasを維持
// ・Frame 3～8の画像確認機能を維持
// ・未取得フレーム診断を維持
// ============================================================

let pose = null;
let poseInitializationPromise = null;

// ============================================================
// リアルタイム骨格表示専用Pose
// ============================================================

let displayPose = null;
let activeDisplayCanvas = null;
let activeDisplayCtx = null;

let poseFrames = [];
let frameCount = 0;
let processedFrameCount = 0;
let failedPoseFrames = [];

let analysisToken = 0;
let activeToken = 0;

let analysisPromise = Promise.resolve();
let resolveAnalysis = null;

let analysisRunning = false;
// ウォームアップ中かどうか
let poseWarmingUp = false;

// 現在の解析対象
let activeVideo = null;
let activeCanvas = null;
let activeCtx = null;
let activeProcessingVideo = null;

// 解析用Canvas
let activeFrameCanvas = null;
let activeFrameCtx = null;

// 解析中のフレーム情報
let activeFrameTime = 0;
let activeVaultBoxResult = null;

// Frame 3～8画像
let diagnosticFrameImages = {};


// ============================================================
// 診断表示の取得・作成
// ============================================================

function getPoseDiagnosticElement() {

    let element = document.getElementById("poseDiagnostic");

    if (element) return element;

    element = document.createElement("div");
    element.id = "poseDiagnostic";

    element.style.cssText = `
        margin-top:10px;
        padding:10px;
        background:#f5f5f5;
        border-radius:8px;
        font-size:14px;
        line-height:1.7;
    `;

    const container = document.getElementById("videoContainer");

    if (container && container.parentElement) {

        container.parentElement.insertBefore(
            element,
            container.nextSibling
        );

    } else {

        document.body.appendChild(element);

    }

    return element;
}


// ============================================================
// 診断表示更新
// ============================================================

function updatePoseDiagnostic(video) {

    const stage =
        window.poseAnalysisStage || "解析開始前";

    const exitReason =
        window.poseAnalysisExitReason || "まだ記録なし";

    const diagnostic = getPoseDiagnosticElement();

    if (!video) return;

    const currentTime = Number(video.currentTime);
    const duration = Number(video.duration);

    const failedFrameList = failedPoseFrames.length
        ? failedPoseFrames.map(item => `
            <div style="padding:4px 0;border-bottom:1px solid #ddd;">
                処理Frame ${item.frame}：
                <strong>${item.time.toFixed(3)} 秒</strong>
            </div>
        `).join("")
        : "現在、未検出フレームはありません。";

    diagnostic.innerHTML = `

        <strong>骨格検出診断 Ver9.3</strong><br>

        解析段階：
        <strong>${stage}</strong><br>

        終了理由：
        <strong>${exitReason}</strong><br>

        処理フレーム数：
        <strong>${processedFrameCount}</strong><br>

        骨格取得フレーム数：
        <strong>${poseFrames.length}</strong><br>

        現在の動画時間：
        <strong>
            ${Number.isFinite(currentTime)
                ? currentTime.toFixed(3)
                : "-"} 秒
        </strong><br>

        動画全体：
        ${Number.isFinite(duration)
            ? duration.toFixed(3)
            : "-"} 秒

        <hr>

        <div id="selectedHandDiagnostic">
            選択着手フレーム：未指定
        </div>

        <hr>

        <strong>Ver8.1：骨格未取得フレーム一覧</strong><br>

        未取得数：
        <strong>${failedPoseFrames.length}</strong> フレーム

        <div style="
            margin-top:8px;
            padding:8px;
            background:#fff;
            border:1px solid #bbb;
            border-radius:6px;
            max-height:220px;
            overflow-y:auto;
        ">
            ${failedFrameList}
        </div>

        <hr>

        <strong>Frame 3～8 画像確認</strong><br>

        <div style="font-size:13px;color:#555;">
            診断表と同じフレーム番号です。
            画像は解析時に固定した映像です。
        </div>

        ${
            [3, 4, 5, 6, 7, 8].map(frameNumber => {

                const item = diagnosticFrameImages[frameNumber];

                return item
                    ? `
                        <div style="
                            margin-top:12px;
                            padding:8px;
                            background:#fff;
                            border:1px solid #bbb;
                            border-radius:6px;
                        ">
                            <strong>Frame ${frameNumber}</strong>

                            <div>
                                動画時間：
                                ${Number(item.time).toFixed(3)} 秒
                            </div>

                            <img
                                src="${item.image}"
                                alt="解析Frame ${frameNumber}"
                                style="
                                    display:block;
                                    max-width:100%;
                                    height:auto;
                                    margin-top:8px;
                                    border:1px solid #999;
                                    border-radius:6px;
                                "
                            >
                        </div>
                    `
                    : `
                        <div style="margin-top:6px;">
                            Frame ${frameNumber}：まだ画像がありません。
                        </div>
                    `;

            }).join("")
        }

    `;
}


// ============================================================
// 選択着手フレームの表示
// ============================================================

function showSelectedHandFrameTime(selectedFrame) {

    getPoseDiagnosticElement();

    const frameNumber = Number(selectedFrame);

    if (!Number.isFinite(frameNumber)) return;

    const targetFrame = poseFrames.find(
        frame => Number(frame.frame) === frameNumber
    );

    const targetElement = document.getElementById(
        "selectedHandDiagnostic"
    );

    if (!targetElement) return;

    if (!targetFrame) {

        targetElement.innerHTML = `
            <strong>選択着手フレーム：${frameNumber}</strong><br>
            該当データを取得できませんでした。
        `;

        return;
    }

    const hand = targetFrame.handPosition;

    targetElement.innerHTML = `

        <strong>選択着手フレーム：${frameNumber}</strong><br>

        動画時間：
        <strong>${Number(targetFrame.time).toFixed(3)} 秒</strong><br>

        手首中央座標：
        ${
            hand
                ? `x=${hand.x.toFixed(3)}, y=${hand.y.toFixed(3)}`
                : "取得できません"
        }

    `;
}


// ============================================================
// 採点用Poseの初期化
// Ver9.3：初期化完了を待ってから解析を開始
// ============================================================

async function initializePose() {

    // すでに初期化中なら、その完了を待つ
    if (poseInitializationPromise) {

        return await poseInitializationPromise;

    }

    // 初期化済みなら再利用
    if (pose) return;

    const initializationTask = (async () => {

        const instance = new Pose({

            locateFile: file =>
                `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`

        });

        instance.onResults(results => {

            window.poseAnalysisStage =
                "採点用onResults受信";

            window.poseAnalysisExitReason =
                "骨格検出結果を受信";

            updatePoseDiagnostic(activeVideo);

            if (!analysisRunning) return;

// ウォームアップ中は採点データに登録しない
if (poseWarmingUp) return;

if (activeToken !== analysisToken) return;

            if (!activeVideo || !activeCanvas || !activeCtx) {
                return;
            }

// ============================================================
// 手首と跳び箱天板の距離を計算
// ============================================================

function calculateHandMeasuredValue(
    leftWrist,
    rightWrist,
    box
) {

    if (
        !isValidPoint(leftWrist) ||
        !isValidPoint(rightWrist) ||
        !box ||
        !Number.isFinite(box.x) ||
        !Number.isFinite(box.y) ||
        !Number.isFinite(box.width) ||
        !Number.isFinite(box.height) ||
        box.width <= 0 ||
        box.height <= 0
    ) {
        return null;
    }

    // 左右の手首と天板上端とのY方向の距離
    const leftDistance = Math.abs(
        leftWrist.y - box.y
    );

    const rightDistance = Math.abs(
        rightWrist.y - box.y
    );

    // 左右の平均値
    return (
        leftDistance + rightDistance
    ) / 2;
}

            onResults(
                results,
                activeVideo,
                activeCanvas,
                activeCtx
            );

        });

        pose = instance;

        window.poseAnalysisStage =
            "採点用Pose設定中";

        updatePoseDiagnostic(activeVideo);

        await instance.setOptions({

            modelComplexity: 1,
            smoothLandmarks: true,
            enableSegmentation: false,
            minDetectionConfidence: 0.6,
            minTrackingConfidence: 0.6

        });

        window.poseAnalysisStage =
            "採点用Pose初期化完了";

        updatePoseDiagnostic(activeVideo);

        console.log("採点用Pose 初期化完了");

    })();

    poseInitializationPromise = initializationTask;

    try {

        await initializationTask;

    } catch (error) {

        console.error(
            "採点用Pose初期化エラー:",
            error
        );

        if (pose) {

            try {
                pose.close();
            } catch (closeError) {
                console.warn("Pose解放エラー:", closeError);
            }

        }

        pose = null;

        throw error;

    } finally {

        if (poseInitializationPromise === initializationTask) {
            poseInitializationPromise = null;
        }

    }
}


// ============================================================
// フレーム情報取得
// ============================================================

function getPoseFrameInfo(frameNumber) {

    const number = Number(frameNumber);

    if (!Number.isFinite(number)) return null;

    return poseFrames.find(
        item => Number(item.frame) === number
    ) || null;

}


// ============================================================
// 解析完了待機
// ============================================================

function waitForPoseComplete() {

    return analysisPromise;

}


// ============================================================
// リアルタイム表示用Poseの初期化
// ============================================================

async function initializeDisplayPose(token) {

    if (displayPose) {

        try {
            displayPose.close();
        } catch (error) {
            console.warn("表示用Pose解放エラー:", error);
        }

        displayPose = null;

    }

    displayPose = new Pose({

        locateFile: file =>
            `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`

    });
await displayPose.setOptions({

    modelComplexity: 0,
    smoothLandmarks: true,
    enableSegmentation: false,
    minDetectionConfidence: 0.6,
    minTrackingConfidence: 0.6

});

    displayPose.onResults(results => {

        if (token !== analysisToken) return;

        if (!activeDisplayCanvas || !activeDisplayCtx) {
            return;
        }

        const canvas = activeDisplayCanvas;
        const ctx = activeDisplayCtx;

        ctx.clearRect(
            0,
            0,
            canvas.width,
            canvas.height
        );

        if (!results.poseLandmarks) return;

        drawConnectors(
            ctx,
            results.poseLandmarks,
            POSE_CONNECTIONS,
            {
                color: "#00ff00",
                lineWidth: 4
            }
        );

        drawLandmarks(
            ctx,
            results.poseLandmarks,
            {
                color: "#ff0000",
                radius: 5
            }
        );

    });

    console.log("リアルタイム表示用Pose 初期化完了");

}


// ============================================================
// 元動画に合わせたリアルタイム骨格表示
// ============================================================

function startDisplayLoop(video, canvas, ctx, token) {

    let sending = false;
    let lastSentTime = -1;

    activeDisplayCanvas = canvas;
    activeDisplayCtx = ctx;

    const displayLoop = async () => {

        if (token !== analysisToken) return;

        if (!displayPose) return;

        if (
            video.paused ||
            video.ended ||
            video.readyState < 2
        ) {

            requestAnimationFrame(displayLoop);
            return;

        }

        if (sending) {

            requestAnimationFrame(displayLoop);
            return;

        }

        const currentTime = Number(video.currentTime);

        if (
            lastSentTime >= 0 &&
            Math.abs(currentTime - lastSentTime) < 0.08
        ) {

            requestAnimationFrame(displayLoop);
            return;

        }

        lastSentTime = currentTime;
        sending = true;

        try {

            await displayPose.send({
                image: video
            });

        } catch (error) {

            console.warn(
                "リアルタイム骨格表示エラー:",
                error
            );

        } finally {

            sending = false;

        }

        requestAnimationFrame(displayLoop);

    };

    requestAnimationFrame(displayLoop);

}


// ============================================================
// 解析用Canvasの準備
// ============================================================

function createFrameCanvas(video) {

    const width = Number(video.videoWidth);
    const height = Number(video.videoHeight);

    if (!width || !height) {

        throw new Error(
            "動画の画像サイズを取得できません。"
        );

    }

    const canvas = document.createElement("canvas");

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d", {
        willReadFrequently: true
    });

    if (!ctx) {

        throw new Error(
            "解析用Canvasを作成できません。"
        );

    }

    return {
        canvas,
        ctx
    };

}


// ============================================================
// 解析フレームを固定
// ============================================================

function captureAnalysisFrame(video) {

    if (!activeFrameCanvas || !activeFrameCtx) {

        throw new Error(
            "解析用Canvasが準備されていません。"
        );

    }

    const width = Number(video.videoWidth);
    const height = Number(video.videoHeight);

    if (
        !width ||
        !height ||
        width !== activeFrameCanvas.width ||
        height !== activeFrameCanvas.height
    ) {

        throw new Error(
            "動画の画像サイズが変化しました。"
        );

    }

    const capturedTime = Number(video.currentTime);

    activeFrameCtx.drawImage(
        video,
        0,
        0,
        width,
        height
    );

    return {
        time: capturedTime,
        canvas: activeFrameCanvas
    };

}


// ============================================================
// 解析専用動画の準備
// ============================================================

async function createAnalysisVideo(originalVideo) {

    const source =
        originalVideo.currentSrc ||
        originalVideo.src;

    if (!source) {

        throw new Error(
            "解析用動画の読み込み元を取得できません。"
        );

    }

    const analysisVideo = document.createElement("video");

    analysisVideo.preload = "auto";
    analysisVideo.muted = true;
    analysisVideo.playsInline = true;

    if (originalVideo.crossOrigin) {
        analysisVideo.crossOrigin = originalVideo.crossOrigin;
    }

    analysisVideo.src = source;
    analysisVideo.load();

    await new Promise((resolve, reject) => {

        if (analysisVideo.readyState >= 1) {
            resolve();
            return;
        }

        const onLoaded = () => {
            cleanup();
            resolve();
        };

        const onError = () => {
            cleanup();
            reject(
                new Error("解析専用動画を読み込めませんでした。")
            );
        };

        const cleanup = () => {

            analysisVideo.removeEventListener(
                "loadedmetadata",
                onLoaded
            );

            analysisVideo.removeEventListener(
                "error",
                onError
            );

        };

        analysisVideo.addEventListener(
            "loadedmetadata",
            onLoaded,
            { once: true }
        );

        analysisVideo.addEventListener(
            "error",
            onError,
            { once: true }
        );

    });

    if (
        analysisVideo.videoWidth !== originalVideo.videoWidth ||
        analysisVideo.videoHeight !== originalVideo.videoHeight
    ) {

        throw new Error(
            "元動画と解析用動画の画像サイズが一致しません。"
        );

    }

    return analysisVideo;

}


// ============================================================
// 指定した動画時間へ移動
// ============================================================

async function seekAnalysisVideo(video, targetTime) {

    const target = Math.max(
        0,
        Math.min(targetTime, video.duration - 0.001)
    );

    if (Math.abs(video.currentTime - target) < 0.001) {

        await new Promise(resolve => {

            requestAnimationFrame(() => {
                requestAnimationFrame(resolve);
            });

        });

        return;

    }

    await new Promise((resolve, reject) => {

        const onSeeked = () => {
            cleanup();
            resolve();
        };

        const onError = () => {
            cleanup();
            reject(
                new Error("解析用動画の移動に失敗しました。")
            );
        };

        const cleanup = () => {

            video.removeEventListener("seeked", onSeeked);
            video.removeEventListener("error", onError);

        };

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

        try {

            video.currentTime = target;

        } catch (error) {

            cleanup();
            reject(error);

        }

    });

    await new Promise(resolve => {

        requestAnimationFrame(() => {
            requestAnimationFrame(resolve);
        });

    });

}


// ============================================================
// 解析専用動画の解放
// ============================================================

function releaseAnalysisVideo(video) {

    if (!video) return;

    try {

        video.pause();
        video.removeAttribute("src");
        video.load();

    } catch (error) {

        console.warn(
            "解析用動画の解放時にエラー:",
            error
        );

    }

    if (activeProcessingVideo === video) {
        activeProcessingVideo = null;
    }

}


// ============================================================
// MediaPipe送信・タイムアウト管理
// ============================================================

function sendPoseWithTimeout(
    poseInstance,
    image,
    timeoutMs = 20000
) {

    return new Promise((resolve, reject) => {

        let completed = false;

        const showStage = stage => {

            window.poseAnalysisStage = stage;

            if (activeVideo) {
                updatePoseDiagnostic(activeVideo);
            }

        };

        showStage("MediaPipe：送信処理の準備");

        if (!poseInstance) {

            reject(
                new Error("採点用Poseが初期化されていません。")
            );

            return;

        }

        if (!image || !image.width || !image.height) {

            reject(
                new Error("送信画像のサイズが取得できません。")
            );

            return;

        }

        const timer = setTimeout(() => {

            if (completed) return;

            completed = true;

            showStage("MediaPipe：タイムアウト");

            reject(
                new Error(
                    `MediaPipeの処理が${timeoutMs / 1000}秒以内に完了しませんでした。`
                )
            );

        }, timeoutMs);

        try {

            showStage("MediaPipe：send()呼び出し直前");

            const result = poseInstance.send({
                image: image
            });

            showStage("MediaPipe：send()呼び出し成功・応答待ち");

            result.then(() => {

                if (completed) return;

                completed = true;

                clearTimeout(timer);

                showStage("MediaPipe：send()完了");

                resolve();

            }).catch(error => {

                if (completed) return;

                completed = true;

                clearTimeout(timer);

                showStage("MediaPipe：send()エラー");

                reject(error);

            });

        } catch (error) {

            if (completed) return;

            completed = true;

            clearTimeout(timer);

            showStage("MediaPipe：send()例外");

            reject(error);

        }

    });

}


// ============================================================
// Ver10.1：採点用Poseウォームアップ
// 本番解析前に最初の1フレームを処理する
// ============================================================

async function warmupPose(video, token) {

    window.poseAnalysisStage =
        "採点用Poseウォームアップ開始";

    window.poseAnalysisExitReason =
        "初回モデル起動準備中";

    updatePoseDiagnostic(video);

    // 動画の画像データが使える状態になるまで待つ
    if (video.readyState < 2) {

        await new Promise((resolve, reject) => {

            const timer = setTimeout(() => {
                cleanup();
                reject(
                    new Error("ウォームアップ用動画の読み込みが完了しません。")
                );
            }, 15000);

            const cleanup = () => {
                clearTimeout(timer);
                video.removeEventListener("loadeddata", onReady);
                video.removeEventListener("error", onError);
            };

            const onReady = () => {
                cleanup();
                resolve();
            };

            const onError = () => {
                cleanup();
                reject(
                    new Error("ウォームアップ用動画の読み込みに失敗しました。")
                );
            };

            video.addEventListener("loadeddata", onReady, { once: true });
            video.addEventListener("error", onError, { once: true });

            if (video.readyState >= 2) {
                cleanup();
                resolve();
            }

        });

    }

    if (token !== analysisToken) {
        throw new Error("ウォームアップ中に解析がキャンセルされました。");
    }

    // 本番解析とは別の一時Canvasを使用
    const info = createFrameCanvas(video);

    info.ctx.drawImage(
        video,
        0,
        0,
        info.canvas.width,
        info.canvas.height
    );

    window.poseAnalysisStage =
        "採点用Pose：初回フレーム送信中";

    updatePoseDiagnostic(video);

    // 初回モデル起動には最大60秒を確保
    await sendPoseWithTimeout(
        pose,
        info.canvas,
        60000
    );

    if (token !== analysisToken) {
        throw new Error("ウォームアップ完了前に解析がキャンセルされました。");
    }

    window.poseAnalysisStage =
        "採点用Poseウォームアップ完了";

    window.poseAnalysisExitReason =
        "初回モデル起動成功";

    updatePoseDiagnostic(video);

    console.log("採点用Pose ウォームアップ完了");

}


// ============================================================
// 解析開始
// ============================================================

async function startPose(video, canvas, ctx) {

    // 前回のデータを初期化
    clearPoseFrames();

    const myToken = analysisToken;

    window.poseAnalysisExitReason = "解析開始";
    window.poseAnalysisStage = "解析準備開始";

    activeToken = myToken;

    activeVideo = video;

    activeDisplayCanvas = canvas;
    activeDisplayCtx = ctx;

    if (!video || !canvas || !ctx) {

        throw new Error(
            "動画またはCanvasの情報を取得できません。"
        );

    }

    if (!video.videoWidth || !video.videoHeight) {

        throw new Error(
            "動画の読み込みが完了していません。"
        );

    }

    // 解析用Canvasを作成
    const frameCanvasInfo = createFrameCanvas(video);

    activeFrameCanvas = frameCanvasInfo.canvas;
    activeFrameCtx = frameCanvasInfo.ctx;

    activeCanvas = activeFrameCanvas;
    activeCtx = activeFrameCtx;

    getPoseDiagnosticElement();

    analysisRunning = true;

    analysisPromise = new Promise(resolve => {
        resolveAnalysis = resolve;
    });

    try {

        // ----------------------------------------------------
        // 採点用Poseの初期化完了を待つ
        // ----------------------------------------------------

        window.poseAnalysisStage =
            "採点用Pose初期化開始";

        updatePoseDiagnostic(video);

        await initializePose();

        if (myToken !== analysisToken) return;

        window.poseAnalysisStage =
            "採点用Pose初期化完了・解析開始準備";

        updatePoseDiagnostic(video);

     
// ----------------------------------------------------
// Ver10.1：採点用Poseのウォームアップ
// ----------------------------------------------------

poseWarmingUp = true;

try {

    await warmupPose(video, myToken);

} finally {

    poseWarmingUp = false;

}

if (myToken !== analysisToken) return;

// ----------------------------------------------------
// リアルタイム表示用Poseを再び有効化
// ----------------------------------------------------

await initializeDisplayPose(myToken);

if (myToken !== analysisToken) return;

startDisplayLoop(
    video,
    canvas,
    ctx,
    myToken
);

console.log("Ver10.1：ウォームアップ後、本番解析を開始します。");


        // ----------------------------------------------------
        // 解析専用動画を使ったフレーム解析
        // ----------------------------------------------------

        const runAnalysis = async () => {

            let processingVideo = null;

            try {

                processingVideo = await createAnalysisVideo(video);

                window.poseAnalysisStage =
                    "解析専用動画の準備完了";

                updatePoseDiagnostic(video);

                if (myToken !== analysisToken) return;

                activeProcessingVideo = processingVideo;

                const duration = Number(processingVideo.duration);

                if (!Number.isFinite(duration) || duration <= 0) {

                    throw new Error(
                        "動画の長さを取得できません。"
                    );

                }

                const interval = 0.1;

                const totalFrames = Math.ceil(
                    duration / interval
                );

                console.log("固定間隔解析開始", {
                    duration,
                    interval,
                    totalFrames
                });

                for (
                    let frameIndex = 0;
                    frameIndex < totalFrames;
                    frameIndex++
                ) {

                    if (myToken !== analysisToken) {

                        window.poseAnalysisExitReason =
                            "前回の解析が無効になったため中止";

                        updatePoseDiagnostic(video);

                        return;

                    }

                    if (!analysisRunning) {

                        window.poseAnalysisExitReason =
                            "analysisRunningがfalseになったため中止";

                        updatePoseDiagnostic(video);

                        return;

                    }

                    const targetTime = Math.min(
                        frameIndex * interval,
                        duration - 0.001
                    );

                    // 指定時刻の画像を読み込む
                    await seekAnalysisVideo(
                        processingVideo,
                        targetTime
                    );

                    window.poseAnalysisStage =
                        `フレーム ${frameIndex} の画像取得完了`;

                    updatePoseDiagnostic(video);

                    if (myToken !== analysisToken) return;

                    if (!analysisRunning) return;

                    // 解析画像をCanvasに固定
                    activeFrameCtx.drawImage(
                        processingVideo,
                        0,
                        0,
                        activeFrameCanvas.width,
                        activeFrameCanvas.height
                    );

                    activeFrameTime = targetTime;

                   // ------------------------------------------------
// 跳び箱検出
// 一時的に人物に隠れた場合は直前の正常座標を使用
// ------------------------------------------------

// 新しい動画の解析開始時にキャッシュをリセット
if (frameIndex === 0) {
    window.__lastValidVaultBoxResult = null;
}

activeVaultBoxResult = null;

if (
    typeof window.detectVaultBox === "function"
) {

    // 現在のフレームで跳び箱を検出
    const currentVaultResult =
        window.detectVaultBox(activeFrameCanvas);

    // 正常検出できた場合
    if (
        currentVaultResult &&
        currentVaultResult.detected === true &&
        currentVaultResult.normalized &&
        Number.isFinite(currentVaultResult.normalized.x) &&
        Number.isFinite(currentVaultResult.normalized.y) &&
        Number.isFinite(currentVaultResult.normalized.width) &&
        Number.isFinite(currentVaultResult.normalized.height)
    ) {

        // 正常検出結果を保存
        window.__lastValidVaultBoxResult = {
            ...currentVaultResult,
            normalized: {
                ...currentVaultResult.normalized
            }
        };

        activeVaultBoxResult =
            window.__lastValidVaultBoxResult;

    }

    // 検出できなかった場合
    else if (
        window.__lastValidVaultBoxResult
    ) {

        // 直前の正常検出座標を一時利用
        activeVaultBoxResult = {
            ...window.__lastValidVaultBoxResult,

            normalized: {
                ...window.__lastValidVaultBoxResult.normalized
            },

            detected: true,
            estimated: true,
            message:
                "人物による一時的な遮蔽のため、直前の検出座標を使用しています。"
        };

    }

    // まだ正常検出したことがない場合
    else {

        activeVaultBoxResult = currentVaultResult;

    }

}

                    // ------------------------------------------------
                    // MediaPipe送信
                    // 初回のみ60秒、2フレーム目以降は20秒
                    // ------------------------------------------------

                    window.poseAnalysisStage =
                        `フレーム ${frameIndex}：MediaPipe送信開始`;

                    updatePoseDiagnostic(video);

                    const timeoutMs =
                        frameIndex === 0 ? 60000 : 20000;

                    await sendPoseWithTimeout(
                        pose,
                        activeFrameCanvas,
                        timeoutMs
                    );

                    window.poseAnalysisStage =
                        `フレーム ${frameIndex}：MediaPipe送信完了`;

                    updatePoseDiagnostic(video);

                    if (myToken !== analysisToken) return;

                    if (!analysisRunning) return;

                    updatePoseDiagnostic(video);

                }

                window.poseAnalysisExitReason =
                    "全フレーム処理完了";

                updatePoseDiagnostic(video);

                console.log("固定間隔解析完了", {

                    processedFrameCount,
                    detectedFrameCount: poseFrames.length,
                    duration

                });

            } catch (error) {

                window.poseAnalysisExitReason =
                    `解析エラー：${String(error.message || error)}`;

                console.error(
                    "固定間隔Pose解析エラー:",
                    error
                );

                const diagnostic =
                    getPoseDiagnosticElement();

                diagnostic.innerHTML += `

                    <hr>

                    <strong style="color:#c00;">
                        採点用解析エラー
                    </strong>

                    <div>
                        ${String(error.message || error)}
                    </div>

                    <div>
                        処理済み：${processedFrameCount} フレーム
                    </div>

                    <div>
                        骨格取得：${poseFrames.length} フレーム
                    </div>

                    <div>
                        未取得：${failedPoseFrames.length} フレーム
                    </div>

                `;

            } finally {

                if (processingVideo) {
                    releaseAnalysisVideo(processingVideo);
                }

                if (myToken === analysisToken) {

                    finishPoseLoop(
                        myToken,
                        video
                    );

                }

            }

        };

        runAnalysis();

    } catch (error) {

        window.poseAnalysisExitReason =
            `初期化エラー：${String(error.message || error)}`;

        console.error(
            "Pose初期化エラー:",
            error
        );

        finishPoseLoop(
            myToken,
            video
        );

    }

}


// ============================================================
// 解析ループ終了
// ============================================================

function finishPoseLoop(token, video) {

    if (token !== analysisToken) {

        window.poseAnalysisExitReason =
            `解析終了時に無効化：token=${token}, analysisToken=${analysisToken}`;

        updatePoseDiagnostic(video);

        return;

    }

    if (!analysisRunning) return;

    window.poseAnalysisStage =
        "採点用解析完了";

    analysisRunning = false;

    updatePoseDiagnostic(video);

    if (resolveAnalysis) {

        resolveAnalysis();
        resolveAnalysis = null;

    }

    console.log("Pose解析ループ終了", {

        processedFrameCount,
        detectedFrameCount: poseFrames.length

    });

}


// ============================================================
// 骨格結果保存
// ============================================================

function onResults(results, video, canvas, ctx) {

    processedFrameCount++;

    if (!ctx || !canvas) {

        updatePoseDiagnostic(video);
        return;

    }

    ctx.clearRect(
        0,
        0,
        canvas.width,
        canvas.height
    );

    // --------------------------------------------------------
    // 跳び箱検出結果
    // --------------------------------------------------------

    const vaultBoxResult = activeVaultBoxResult;

    const diagnostic =
        document.getElementById("vaultDiagnostic");

    if (
        vaultBoxResult &&
        vaultBoxResult.detected === true
    ) {

        if (diagnostic) {

            diagnostic.textContent =
                "跳び箱検出：成功（同一フレームから取得）";

        }

        if (
            typeof window.drawVaultBoxDetection === "function"
        ) {

            window.drawVaultBoxDetection(
                canvas,
                vaultBoxResult
            );

        }

    } else {

        if (diagnostic) {

            diagnostic.textContent =
                "跳び箱検出：候補なし";

        }

    }

    // --------------------------------------------------------
    // 骨格未取得の場合
    // --------------------------------------------------------

    if (!results.poseLandmarks) {

        failedPoseFrames.push({

            frame: processedFrameCount - 1,
            time: Number(activeFrameTime)

        });

        updatePoseDiagnostic(video);

        return;

    }

    // --------------------------------------------------------
    // 骨格描画
    // --------------------------------------------------------

    drawConnectors(
        ctx,
        results.poseLandmarks,
        POSE_CONNECTIONS,
        {
            color: "#00ff00",
            lineWidth: 4
        }
    );

    drawLandmarks(
        ctx,
        results.poseLandmarks,
        {
            color: "#ff0000",
            radius: 5
        }
    );

    // --------------------------------------------------------
    // Frame 3～8の画像保存
    // --------------------------------------------------------

    if (
        frameCount >= 3 &&
        frameCount <= 8 &&
        activeFrameCanvas
    ) {

        try {

            diagnosticFrameImages[frameCount] = {

                image: activeFrameCanvas.toDataURL(
                    "image/jpeg",
                    0.85
                ),

                time: Number(activeFrameTime)

            };

        } catch (error) {

            console.error(
                `Frame ${frameCount}画像の保存に失敗:`,
                error
            );

            delete diagnosticFrameImages[frameCount];

        }

    }

    // --------------------------------------------------------
    // 座標保存
    // --------------------------------------------------------

    const landmarks = results.poseLandmarks.map(point => ({

        x: Number(point.x),
        y: Number(point.y),
        z: Number(point.z),
        visibility: Number(point.visibility ?? 1)

    }));

const leftWrist = landmarks[15];
const rightWrist = landmarks[16];


    let handPosition = null;

    if (
        isValidPoint(leftWrist) &&
        isValidPoint(rightWrist)
    ) {

        handPosition = {

            x: (leftWrist.x + rightWrist.x) / 2,
            y: (leftWrist.y + rightWrist.y) / 2

        };

    }

    const leftElbow = landmarks[13];
    const rightElbow = landmarks[14];

    const leftHip = landmarks[23];
    const rightHip = landmarks[24];

    const leftKnee = landmarks[25];
    const rightKnee = landmarks[26];

    const leftAnkle = landmarks[27];
    const rightAnkle = landmarks[28];

    // --------------------------------------------------------
    // 手首と跳び箱の相対位置
    // --------------------------------------------------------

    let handPositionRelativeToVault = null;
    let leftHandPositionRelativeToVault = null;
    let rightHandPositionRelativeToVault = null;

    if (
        vaultBoxResult &&
        vaultBoxResult.detected &&
        vaultBoxResult.normalized &&
        vaultBoxResult.normalized.width > 0 &&
        vaultBoxResult.normalized.height > 0
    ) {

        const box = vaultBoxResult.normalized;

        if (isValidPoint(leftWrist)) {

            leftHandPositionRelativeToVault = {

                x: (leftWrist.x - box.x) / box.width,
                y: (leftWrist.y - box.y) / box.height

            };

        }

        if (isValidPoint(rightWrist)) {

            rightHandPositionRelativeToVault = {

                x: (rightWrist.x - box.x) / box.width,
                y: (rightWrist.y - box.y) / box.height

            };

        }

        if (
            leftHandPositionRelativeToVault &&
            rightHandPositionRelativeToVault
        ) {

            handPositionRelativeToVault = {

                x: (
                    leftHandPositionRelativeToVault.x +
                    rightHandPositionRelativeToVault.x
                ) / 2,

                y: (
                    leftHandPositionRelativeToVault.y +
                    rightHandPositionRelativeToVault.y
                ) / 2

            };

        }

    }

    // --------------------------------------------------------
// 手首と天板の実測距離
// --------------------------------------------------------

let handMeasured = null;

if (
    vaultBoxResult &&
    vaultBoxResult.detected &&
    vaultBoxResult.normalized
) {

    handMeasured = calculateHandMeasuredValue(
        leftWrist,
        rightWrist,
        vaultBoxResult.normalized
    );

}
    // --------------------------------------------------------
    // フレーム情報保存
    // --------------------------------------------------------

    const frameData = {

        frame: frameCount,

        time: Number(activeFrameTime),

        handMeasured: handMeasured,
handBoxDistance: handMeasured,

        vaultBox: (
            vaultBoxResult &&
            vaultBoxResult.detected
        ) ? {

            x: vaultBoxResult.normalized.x,
            y: vaultBoxResult.normalized.y,
            width: vaultBoxResult.normalized.width,
            height: vaultBoxResult.normalized.height,
            confidence: vaultBoxResult.confidence

        } : null,

        vaultBoxDetected: !!(
    vaultBoxResult &&
    vaultBoxResult.detected
),

vaultBoxMessage:
    vaultBoxResult?.message || "検出結果なし",

vaultBoxDiagnostics:
    vaultBoxResult?.diagnostics || null,

        leftHandPositionRelativeToVault:
            leftHandPositionRelativeToVault,

        rightHandPositionRelativeToVault:
            rightHandPositionRelativeToVault,

        handPositionRelativeToVault:
            handPositionRelativeToVault,

        landmarks: landmarks,

        handPosition: handPosition,

        leftWrist: copyPoint(leftWrist),
        rightWrist: copyPoint(rightWrist),

        leftElbow: copyPoint(leftElbow),
        rightElbow: copyPoint(rightElbow),

        leftHip: copyPoint(leftHip),
        rightHip: copyPoint(rightHip),

        leftKnee: copyPoint(leftKnee),
        rightKnee: copyPoint(rightKnee),

        leftAnkle: copyPoint(leftAnkle),
        rightAnkle: copyPoint(rightAnkle),

        visibility: {

            leftWrist: getVisibility(leftWrist),
            rightWrist: getVisibility(rightWrist),
            leftKnee: getVisibility(leftKnee),
            rightKnee: getVisibility(rightKnee),
            leftAnkle: getVisibility(leftAnkle),
            rightAnkle: getVisibility(rightAnkle)

        }

    };

    poseFrames.push(frameData);

    frameCount++;

    updatePoseDiagnostic(video);

}


// ============================================================
// 座標の有効性確認
// ============================================================

function isValidPoint(point) {

    return !!(
        point &&
        Number.isFinite(point.x) &&
        Number.isFinite(point.y)
    );

}

function copyPoint(point) {

    if (!isValidPoint(point)) return null;

    return {

        x: point.x,
        y: point.y,
        z: point.z,
        visibility: point.visibility

    };

}

function getVisibility(point) {

    if (!point) return 0;

    const value = Number(point.visibility);

    return Number.isFinite(value) ? value : 0;

}


// ============================================================
// フレーム取得
// ============================================================

function getPoseFrames() {

    return poseFrames;

}


// ============================================================
// フレームリセット
// ============================================================

function clearPoseFrames() {

    // 古い解析ループを無効化
    analysisToken++;

    // 前回の完了待機を解除
    if (resolveAnalysis) {

        resolveAnalysis();
        resolveAnalysis = null;

    }

    analysisRunning = false;
    poseWarmingUp = false;

    // 解析専用動画を解放
    if (activeProcessingVideo) {

        releaseAnalysisVideo(
            activeProcessingVideo
        );

    }

    // 現在の解析対象を解除
    activeVideo = null;
    activeCanvas = null;
    activeCtx = null;

    // 表示用Canvasを解除
    activeDisplayCanvas = null;
    activeDisplayCtx = null;

    // 表示用Poseを解放
    if (displayPose) {

        try {

            displayPose.close();

        } catch (error) {

            console.warn(
                "表示用Pose解放エラー:",
                error
            );

        }

        displayPose = null;

    }

    // 解析Canvasを解除
    activeFrameCanvas = null;
    activeFrameCtx = null;

    activeFrameTime = 0;
    activeVaultBoxResult = null;

    // Frame 3～8画像を消去
    diagnosticFrameImages = {};

    activeToken = analysisToken;

    // 解析待機を初期化
    analysisPromise = Promise.resolve();

    // データを初期化
    poseFrames = [];

    frameCount = 0;
    processedFrameCount = 0;

    failedPoseFrames = [];

    console.log("Poseデータをリセットしました", {
        analysisToken
    });

}

// ============================================================
// 手首と跳び箱天板の距離を計算
// ============================================================

function calculateHandMeasuredValue(
    leftWrist,
    rightWrist,
    box
) {

    if (
        !isValidPoint(leftWrist) ||
        !isValidPoint(rightWrist) ||
        !box ||
        !Number.isFinite(box.x) ||
        !Number.isFinite(box.y) ||
        !Number.isFinite(box.width) ||
        !Number.isFinite(box.height) ||
        box.width <= 0 ||
        box.height <= 0
    ) {
        return null;
    }

    const leftDistance = Math.abs(
        leftWrist.y - box.y
    );

    const rightDistance = Math.abs(
        rightWrist.y - box.y
    );

    return (
        leftDistance + rightDistance
    ) / 2;
}

// ============================================================
// 公開関数
// ============================================================

window.startPose = startPose;
window.getPoseFrames = getPoseFrames;
window.clearPoseFrames = clearPoseFrames;
window.getPoseFrameInfo = getPoseFrameInfo;
window.showSelectedHandFrameTime = showSelectedHandFrameTime;
window.waitForPoseComplete = waitForPoseComplete;

console.log("pose.js Ver9.3 読み込み成功");
