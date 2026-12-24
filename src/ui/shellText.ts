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
    limited: 'stopped by the time limit on this device',
    off: 'Not available',
    unavailable: 'optimaru could not start on this device, so there is no comparison. Your own number still counts.',
    mismatch: "optimaru's answer did not pass this page's own check, so it is not shown.",

    // The buttons.
    undo: 'Undo',
    redo: 'Redo',
    reset: 'Start over',
    reveal: "Show optimaru's answer",
    revealEarly: 'Give up',
    revealSure: 'Tap again to give up',
    revealWaiting: 'Still solving…',
    finish: 'Finish',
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
    openingNote: 'The answer you both found.',
    beatOpeningNote: 'Your answer, better than the one optimaru found.',

    // The result.
    result: 'Result',
    headTie: 'You tied optimaru.',
    headBeat: "You beat optimaru's answer.",
    headBehind: (gap: string) => `${gap} behind optimaru`,
    headUnfinished: "You looked at optimaru's answer.",
    headSolo: 'Your answer is in.',
    beatNote: (steps: string) =>
      `It had ${steps} steps on this board. The engine gives no proof that its answer is the best, and here it was not.`,
    unfinishedNote: 'Play again and finish an answer of your own to compare.',
    soloNote: 'optimaru could not start on this device, so there is no comparison.',
    firstTry: 'First try',
    fixes: (n: number) => (n === 1 ? 'After 1 fix' : `After ${n} fixes`),
    time: 'Time',
    engineDid: (steps: string, time: string) => `optimaru tried ${steps} changes in ${time} on this device.`,
    engineDidFaster: (steps: string, time: string, times: string) =>
      `optimaru tried ${steps} changes in ${time} on this device, about ${times} times faster than you.`,
    engineLimited: (steps: string, limit: string, time: string) =>
      `On this device the time limit stopped optimaru after ${steps} of ${limit} changes (${time}), so its answer here may differ from the one on a faster device.`,
    engineFacts: (version: string, steps: string) => `optimaru ${version} · seed 0 · ${steps} steps`,
    engineFound: (step: string, time: string) => `answer found at step ${step}, after ${time}`,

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
    again: 'Play again',

    practice: 'Practice',
    practiceNote: 'Practice: this attempt is not recorded.',
    notCounted: (day: string) => `This was the puzzle of ${day}, so it does not count for your streak.`,
    streak: (days: number) => (days === 1 ? '1-day streak' : `${days}-day streak`),

    rematch: (steps: string) => `Rematch: give optimaru ${steps} steps`,
    rematchRunning: (steps: string) => `optimaru is searching again, now with ${steps} steps…`,
    rematchBest: (value: string, step: string) => `Best so far: ${value} at step ${step}.`,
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
    friendValue: (value: string) => `Your friend: ${value}`,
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
    progress: (done: number, total: number) => `${total}개 중 ${done}개`,

    sealed: '첫 시도를 마치면 공개',
    solving: '같은 문제를 푸는 중…',
    doneIn: (time: string) => `${time} 만에 완료`,
    limited: '이 기기에서는 시간 제한으로 중단됨',
    off: '사용할 수 없음',
    unavailable: '이 기기에서는 optimaru를 실행할 수 없어 비교할 수 없습니다. 내 기록은 그대로 남습니다.',
    mismatch: 'optimaru의 답이 이 페이지의 자체 검증을 통과하지 못해 표시하지 않습니다.',

    undo: '실행 취소',
    redo: '다시 실행',
    reset: '처음부터',
    reveal: 'optimaru의 답 보기',
    revealEarly: '포기하기',
    revealSure: '한 번 더 누르면 포기',
    revealWaiting: '아직 푸는 중…',
    finish: '마치기',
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
    openingNote: '양쪽이 똑같이 찾은 답입니다.',
    beatOpeningNote: 'optimaru가 찾은 답보다 좋은 내 답입니다.',

    result: '결과',
    headTie: 'optimaru와 동점입니다.',
    headBeat: 'optimaru의 답을 이겼습니다.',
    headBehind: (gap: string) => `optimaru보다 ${gap} 뒤졌습니다`,
    headUnfinished: 'optimaru의 답을 확인했습니다.',
    headSolo: '답을 완성했습니다.',
    beatNote: (steps: string) =>
      `optimaru는 이 문제에 ${steps}단계를 썼습니다. 엔진은 자기 답이 최선이라고 증명하지 않으며, 이번에는 최선이 아니었습니다.`,
    unfinishedNote: '다시 도전해 내 답을 완성하면 비교할 수 있습니다.',
    soloNote: '이 기기에서는 optimaru를 실행할 수 없어 비교가 없습니다.',
    firstTry: '첫 시도',
    fixes: (n: number) => `${n}번 고친 뒤`,
    time: '걸린 시간',
    engineDid: (steps: string, time: string) => `optimaru는 이 기기에서 ${time} 동안 ${steps}번의 변경을 시도했습니다.`,
    engineDidFaster: (steps: string, time: string, times: string) =>
      `optimaru는 이 기기에서 ${time} 동안 ${steps}번의 변경을 시도했습니다. 나보다 약 ${times}배 빨랐습니다.`,
    engineLimited: (steps: string, limit: string, time: string) =>
      `이 기기에서는 시간 제한 때문에 optimaru가 ${limit}번 중 ${steps}번의 변경만 시도하고 멈췄습니다(${time}). 더 빠른 기기에서는 답이 다를 수 있습니다.`,
    engineFacts: (version: string, steps: string) => `optimaru ${version} · 시드 0 · ${steps}단계`,
    engineFound: (step: string, time: string) => `${step}단계(${time})에서 이 답을 찾음`,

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
    again: '다시 도전',

    practice: '연습',
    practiceNote: '연습이라 이번 기록은 남지 않습니다.',
    notCounted: (day: string) => `${day}의 퍼즐이라 연속 기록에는 들어가지 않습니다.`,
    streak: (days: number) => `${days}일 연속`,

    rematch: (steps: string) => `재대결: optimaru에게 ${steps}단계 주기`,
    rematchRunning: (steps: string) => `optimaru가 이번에는 ${steps}단계로 다시 찾고 있습니다…`,
    rematchBest: (value: string, step: string) => `지금까지 가장 좋은 답: ${value} (${step}단계)`,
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
    friendValue: (value: string) => `친구: ${value}`,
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
