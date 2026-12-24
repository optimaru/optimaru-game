// The words of the game shell and the result card, in English and Korean. Changed together; the Korean is
// written for Korean readers, in the formal style, not translated word for word.
//
// What may be said here is in AGENTS.md ("What the site may claim"): the engine's answer is "optimaru's
// answer", never "the optimum", and every number called the engine's was computed on this device.

export const shellText = {
  en: {
    you: 'You',
    engine: 'optimaru',
    progress: (done: number, total: number) => `${done} of ${total}`,

    // The engine's side of the status, before its answer may be seen.
    sealed: 'Shown after your first try',
    solving: 'Solving the same board…',
    doneIn: (time: string) => `Done in ${time}`,
    doneInSolves: (solves: string, time: string) => `${solves} solves, ${time}`,
    limited: 'stopped by the time limit on this device',
    off: 'Not available',
    unavailable: 'optimaru could not start on this device, so there is no comparison. Your own number still counts.',
    mismatch: "optimaru's answer did not pass this page's own check, so it is not shown.",

    // The buttons.
    undo: 'Undo',
    redo: 'Redo',
    reset: 'Start over',
    reveal: "Show optimaru's answer",
    // On a phone, where five buttons share a row.
    revealShort: "optimaru's answer",
    revealEarly: 'Give up',
    revealSure: 'Tap again to give up',
    revealWaiting: 'Still solving…',
    finish: 'Finish',

    // "Optimize from here": the player's decisions stay, optimaru makes the rest.
    ask: 'Optimize from here',
    fillBack: 'Back to my board',
    fillClose: 'Close',
    fillTake: 'Fill it in',
    fillSolving: 'Deciding the rest…',
    fillKept: (kept: string) => `${kept} kept`,
    fillRest: (kept: string, value: string) =>
      `With your ${kept} ${kept === '1' ? 'decision' : 'decisions'} kept, the best optimaru found is ${value}.`,
    fillNoWay: 'With these decisions kept, optimaru found no answer either that keeps every rule.',
    fillFailed: 'The engine did not answer. Go back and ask again.',
    filled: 'Filled in. Undo brings your own board back.',
    fillSlider: 'How many of my decisions stay',
    fillFirst: (kept: string, count: string, value: string) => `First ${kept} of my ${count} decisions kept: ${value}`,
    fillAll: (count: string, value: string) => `All ${count} of my decisions kept: ${value}`,
    fillNone: (value: string) => `None of my decisions kept: ${value}`,
    fillCost: (decision: string, cost: string) => `Decision ${decision}: ${cost}`,
    fillCosts: 'Working out what each decision cost…',
    fillCostliest: (decision: string, cost: string) => `The gap opened most at decision ${decision}: ${cost}.`,
    fillNoCost: 'None of these decisions cost anything.',
    fillWhere: 'Where did the gap open?',

    viewLabel: 'Which answer to show',
    viewBoth: 'Both',
    viewMine: 'Mine',
    viewRival: 'optimaru',
    replay: 'Replay',
    replayLabel: "Replay optimaru's solve",
    skip: 'Skip',
    replayStep: (step: string, time: string) => `Step ${step} · ${time}`,
    replayAhead: 'ahead of you',
    replayNote: "optimaru's real steps on this board, slowed down so you can follow them.",
    replayNoteSolves: (solves: string) =>
      `The best of optimaru's ${solves} solves: its real steps, slowed down so you can follow them.`,
    // Not "the same answer": in most games several answers come to the same number.
    openingNote: "Your answer and optimaru's come to the same number.",
    beatOpeningNote: 'Your answer, better than the one optimaru found.',

    // The result.
    result: 'Result',
    headTie: 'You tied optimaru.',
    headBeat: "You beat optimaru's answer.",
    headBehind: (gap: string) => `${gap} behind optimaru`,
    headJoint: 'Finished together with optimaru.',
    headUnfinished: "You looked at optimaru's answer.",
    headSolo: 'Your answer is in.',
    beatNote: (steps: string) =>
      `It had ${steps} steps on this board. The engine gives no proof that its answer is the best, and here it was not.`,
    jointNote: 'optimaru filled in a part of this answer, so it has no rank.',
    unfinishedNote: 'Play again and finish an answer of your own to compare.',
    soloNote: 'optimaru could not start on this device, so there is no comparison.',
    firstTry: 'First try',
    fixes: (n: number) => (n === 1 ? 'After 1 fix' : `After ${n} fixes`),
    together: 'Together',
    asked: (n: number) => `You asked optimaru ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`} on the way.`,
    time: 'Time',
    engineDid: (steps: string, time: string) => `optimaru tried ${steps} changes in ${time} on this device.`,
    engineDidFaster: (steps: string, time: string, times: string) =>
      `optimaru tried ${steps} changes in ${time} on this device, about ${times} times faster than you.`,
    engineLimited: (steps: string, limit: string, time: string) =>
      `On this device the time limit stopped optimaru after ${steps} of ${limit} changes (${time}), so its answer here may differ from the one on a faster device.`,
    engineSolves: (solves: string) =>
      `It solved the board ${solves} times, each time with other random choices, and kept the best answer.`,
    engineFacts: (version: string, steps: string) => `optimaru ${version} · seed 0 · ${steps} steps`,
    engineFactsSolves: (version: string, lastSeed: string, steps: string) =>
      `optimaru ${version} · seeds 0 to ${lastSeed} · ${steps} steps each`,
    engineFound: (step: string, time: string) => `answer found at step ${step}, after ${time}`,
    engineFoundSolves: (seed: string, step: string, time: string) =>
      `answer found from seed ${seed} at step ${step}, after ${time}`,

    share: 'Share',
    copy: 'Copy result',
    image: 'Save image',
    copied: 'Copied.',
    shared: 'Shared.',
    saved: 'Image saved.',
    shareFailed: 'Could not copy. Open "What is shared" and select the text.',
    shareWhat: 'What is shared',
    pictureMe: 'Me',
    pictureSolo: 'My answer',
    pictureSeen: "Looked at optimaru's answer",
    pictureJoint: 'Finished together with optimaru',
    pictureAsked: (n: number) => `asked optimaru ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`}`,
    again: 'Play again',

    practice: 'Practice',
    practiceNote: 'Practice: this attempt is not recorded.',
    notCounted: (day: string) => `This was the puzzle of ${day}, so it does not count for your streak.`,
    streak: (days: number) => (days === 1 ? '1-day streak' : `${days}-day streak`),

    rematch: (steps: string) => `Rematch: give optimaru ${steps} steps`,
    rematchRunning: (steps: string) => `optimaru is searching again, now with ${steps} steps…`,
    rematchBest: (value: string, step: string) => `Best so far: ${value} at step ${step}.`,
    rematchBestSolves: (value: string) => `Best so far: ${value}.`,
    rematchAhead: (steps: string, value: string, gap: string) =>
      `With ${steps} steps optimaru found ${value}, ${gap} better than yours.`,
    rematchTie: (steps: string, value: string) => `With ${steps} steps optimaru found ${value}, the same as yours.`,
    rematchBehind: (steps: string, value: string, gap: string) =>
      `Even with ${steps} steps optimaru found ${value}. You are still ${gap} better.`,
    rematchFailed: 'The rematch could not run on this device.',
    rematchGap: 'after the rematch',

    friendSealed: 'A friend sent you this board. Can you do better?',
    friendGap: (gap: string) => `A friend finished ${gap} behind optimaru. Can you do better?`,
    friendTie: 'A friend tied optimaru on this board. Can you?',
    friendBeat: "A friend beat optimaru's answer on this board. Can you?",
    friendValue: (value: string) => `Your friend:\u00a0${value}`,
    friendWon: 'you did better',
    friendLost: 'your friend did better',
    friendDrew: 'the same as yours',

    open: 'Open the game',
    fullResult: 'Full result',
    loading: 'Loading the board…',
    failed: 'This board could not be loaded. Reload the page to try again.',
  },
  ko: {
    you: '나',
    engine: 'optimaru',
    progress: (done: number, total: number) => `${done} / ${total}`,

    sealed: '첫 시도를 마치면 공개',
    solving: '같은 문제를 푸는 중…',
    doneIn: (time: string) => `${time} 만에 완료`,
    doneInSolves: (solves: string, time: string) => `${solves}번 풀이, ${time}`,
    limited: '이 기기에서는 시간 제한으로 중단됨',
    off: '사용할 수 없음',
    unavailable: '이 기기에서는 optimaru를 실행할 수 없어 비교할 수 없습니다. 내 기록은 그대로 남습니다.',
    mismatch: 'optimaru의 답이 이 페이지의 자체 검증을 통과하지 못해 표시하지 않습니다.',

    undo: '실행 취소',
    redo: '다시 실행',
    reset: '처음부터',
    reveal: 'optimaru의 답 보기',
    revealShort: 'optimaru의 답 보기',
    revealEarly: '포기하기',
    revealSure: '한 번 더 누르면 포기',
    revealWaiting: '아직 푸는 중…',
    finish: '마치기',

    ask: '현재 상태에서 최적화',
    fillBack: '내 판으로 돌아가기',
    fillClose: '닫기',
    fillTake: '이대로 채우기',
    fillSolving: '나머지를 정하는 중…',
    fillKept: (kept: string) => `${kept}개 유지`,
    fillRest: (kept: string, value: string) =>
      `내가 정한 ${kept}개는 그대로 두고 나머지를 optimaru가 정하면 ${value}입니다.`,
    fillNoWay: '이 결정을 그대로 두고는 optimaru도 규칙을 모두 지키는 답을 찾지 못했습니다.',
    fillFailed: '엔진이 응답하지 않았습니다. 돌아가서 다시 시도해 주세요.',
    filled: '채웠습니다. 실행 취소를 누르면 내 판으로 돌아갑니다.',
    fillSlider: '그대로 둘 내 결정의 수',
    fillFirst: (kept: string, count: string, value: string) =>
      `내 결정 ${count}개 중 처음 ${kept}개를 그대로 두면 ${value}`,
    fillAll: (count: string, value: string) => `내 결정 ${count}개를 모두 그대로 두면 ${value}`,
    fillNone: (value: string) => `내 결정을 하나도 두지 않으면 ${value}`,
    fillCost: (decision: string, cost: string) => `${decision}번째 결정: ${cost}`,
    fillCosts: '결정마다 얼마나 벌어졌는지 계산하는 중…',
    fillCostliest: (decision: string, cost: string) => `${decision}번째 결정에서 가장 많이 벌어졌습니다: ${cost}`,
    fillNoCost: '벌어진 결정이 없습니다.',
    fillWhere: '어디서 벌어졌을까요?',

    viewLabel: '표시할 답',
    viewBoth: '둘 다',
    viewMine: '내 답',
    viewRival: 'optimaru',
    replay: '다시 보기',
    replayLabel: 'optimaru의 풀이 다시 보기',
    skip: '건너뛰기',
    replayStep: (step: string, time: string) => `${step}단계 · ${time}`,
    replayAhead: '나보다 앞섬',
    replayNote: 'optimaru가 이 문제를 실제로 푼 과정을 눈으로 따라갈 수 있게 느리게 보여 줍니다.',
    replayNoteSolves: (solves: string) =>
      `optimaru의 풀이 ${solves}번 가운데 가장 좋았던 풀이를 눈으로 따라갈 수 있게 느리게 보여 줍니다.`,
    openingNote: '내 답과 optimaru의 답은 값이 같습니다.',
    beatOpeningNote: 'optimaru가 찾은 답보다 좋은 내 답입니다.',

    result: '결과',
    headTie: 'optimaru와 동점입니다.',
    headBeat: 'optimaru의 답을 이겼습니다.',
    headBehind: (gap: string) => `optimaru보다 ${gap} 뒤졌습니다`,
    headJoint: 'optimaru와 함께 완성했습니다.',
    headUnfinished: 'optimaru의 답을 확인했습니다.',
    headSolo: '답을 완성했습니다.',
    beatNote: (steps: string) =>
      `optimaru는 이 문제에 ${steps}단계를 썼습니다. 엔진은 자기 답이 최선이라고 증명하지 않으며, 이번에는 최선이 아니었습니다.`,
    jointNote: 'optimaru가 일부를 채운 답이라 등급은 없습니다.',
    unfinishedNote: '다시 도전해 내 답을 완성하면 비교할 수 있습니다.',
    soloNote: '이 기기에서는 optimaru를 실행할 수 없어 비교가 없습니다.',
    firstTry: '첫 시도',
    fixes: (n: number) => `${n}번 고친 뒤`,
    together: '함께 완성',
    asked: (n: number) => `푸는 동안 optimaru에게 ${n}번 물어봤습니다.`,
    time: '걸린 시간',
    engineDid: (steps: string, time: string) => `optimaru는 이 기기에서 ${time} 동안 ${steps}번의 변경을 시도했습니다.`,
    engineDidFaster: (steps: string, time: string, times: string) =>
      `optimaru는 이 기기에서 ${time} 동안 ${steps}번의 변경을 시도했습니다. 나보다 약 ${times}배 빨랐습니다.`,
    engineLimited: (steps: string, limit: string, time: string) =>
      `이 기기에서는 시간 제한 때문에 optimaru가 ${limit}번 중 ${steps}번의 변경만 시도하고 멈췄습니다(${time}). 더 빠른 기기에서는 답이 다를 수 있습니다.`,
    engineSolves: (solves: string) => `무작위 선택을 달리해 ${solves}번 풀고 그중 가장 좋은 답을 골랐습니다.`,
    engineFacts: (version: string, steps: string) => `optimaru ${version} · 시드 0 · ${steps}단계`,
    engineFactsSolves: (version: string, lastSeed: string, steps: string) =>
      `optimaru ${version} · 시드 0~${lastSeed} · 각 ${steps}단계`,
    engineFound: (step: string, time: string) => `${step}단계(${time})에서 이 답을 찾음`,
    engineFoundSolves: (seed: string, step: string, time: string) =>
      `시드 ${seed}의 ${step}단계(${time})에서 이 답을 찾음`,

    share: '공유하기',
    copy: '결과 복사',
    image: '이미지 저장',
    copied: '복사했습니다.',
    shared: '공유했습니다.',
    saved: '이미지를 저장했습니다.',
    shareFailed: '복사하지 못했습니다. "공유되는 내용"을 열어 직접 선택해 주세요.',
    shareWhat: '공유되는 내용',
    pictureMe: '나',
    pictureSolo: '내 답',
    pictureSeen: 'optimaru의 답을 확인함',
    pictureJoint: 'optimaru와 함께 완성',
    pictureAsked: (n: number) => `optimaru에게 ${n}번 물어봄`,
    again: '다시 도전',

    practice: '연습',
    practiceNote: '연습이라 이번 기록은 남지 않습니다.',
    notCounted: (day: string) => `${day}의 퍼즐이라 연속 기록에는 들어가지 않습니다.`,
    streak: (days: number) => `${days}일 연속`,

    rematch: (steps: string) => `재대결: optimaru에게 ${steps}단계 주기`,
    rematchRunning: (steps: string) => `optimaru가 이번에는 ${steps}단계로 다시 찾고 있습니다…`,
    rematchBest: (value: string, step: string) => `지금까지 가장 좋은 답: ${value} (${step}단계)`,
    rematchBestSolves: (value: string) => `지금까지 가장 좋은 답: ${value}`,
    rematchAhead: (steps: string, value: string, gap: string) =>
      `${steps}단계를 주자 optimaru가 ${value}를 찾았습니다. 내 답보다 ${gap} 좋습니다.`,
    rematchTie: (steps: string, value: string) => `${steps}단계를 주자 optimaru도 내 답과 같은 ${value}를 찾았습니다.`,
    rematchBehind: (steps: string, value: string, gap: string) =>
      `${steps}단계를 줘도 optimaru는 ${value}에 그쳤습니다. 여전히 내 답이 ${gap} 좋습니다.`,
    rematchFailed: '이 기기에서는 재대결을 실행할 수 없습니다.',
    rematchGap: '재대결 기준',

    friendSealed: '친구가 이 문제를 보냈습니다. 더 잘할 수 있을까요?',
    friendGap: (gap: string) => `친구는 optimaru보다 ${gap} 뒤졌습니다. 더 잘할 수 있을까요?`,
    friendTie: '친구는 이 문제에서 optimaru와 동점을 냈습니다. 도전해 보세요.',
    friendBeat: '친구는 이 문제에서 optimaru의 답을 이겼습니다. 도전해 보세요.',
    friendValue: (value: string) => `친구:\u00a0${value}`,
    friendWon: '내가 더 잘했습니다',
    friendLost: '친구가 더 잘했습니다',
    friendDrew: '내 답과 같습니다',

    open: '게임 열기',
    fullResult: '전체 결과',
    loading: '문제를 불러오는 중…',
    failed: '문제를 불러오지 못했습니다. 페이지를 새로 고쳐 다시 시도해 주세요.',
  },
};

export type ShellText = (typeof shellText)['en'];
