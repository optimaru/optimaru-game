// The words on the board of Shop Floor, for the eye and for a screen reader. English and Korean are changed together.
// In Korean a machine is followed only by particles that fit every name; the letters of the jobs all end in a vowel.

export const t = {
  en: {
    mine: 'Your plan',
    rival: 'optimaru\u2019s plan',
    same: 'Your plan and optimaru\u2019s: the same',
    you: 'You',
    both: 'You and optimaru',
    me: 'Me',
    meToo: 'Me and optimaru',
    legend: 'Outlined: in another order in optimaru\u2019s plan.',
    filled: 'Your steps, with the rest placed by optimaru',
    added: 'placed by optimaru',
    turn: (k: number) => `your decision ${k}`,
    chart: (whose: string, end: string) =>
      `${whose}: a row for every machine, time runs from left to right. Everything is done after ${end}.`,
    hours: 'h',
    jobs: 'Jobs. Press one to put its next step on its machine.',
    job: (job: string, next: string, from: string, then: string) => `Job ${job}. Next: ${next}, from ${from}.${then}`,
    step: (machine: string, length: string) => `${machine} ${length}`,
    then: (steps: string) => ` Then: ${steps}.`,
    finished: (job: string, end: string) => `Job ${job} is done after ${end}.`,
    done: (end: string) => `Done after ${end}`,
    block: (job: string, machine: string, from: string, to: string) => `${job} on ${machine}, ${from} to ${to}`,
    back: 'the last step so far: take it back',
    decides: 'one of the steps that decide the end',
    spare: (time: string) => `could start ${time} later`,
    mark: (machine: string, a: string, b: string) => `${machine}: swap ${a} and ${b}`,
    saidNow: (job: string, machine: string) => `${job} starts on ${machine} without a wait.`,
    saidWaits: (job: string, machine: string, time: string) => `${job} waits ${time} for its turn on ${machine}.`,
    saidIdle: (job: string, machine: string, time: string) =>
      `${machine} stands idle for ${time} before ${job} starts.`,
    saidBlock: (block: string) => `${block}.`,
    saidDecides: (job: string, machine: string) =>
      `${job} on ${machine} helps decide the end. Tap \u21c4, or drag it past its neighbour.`,
    saidSpare: (job: string, machine: string, time: string) =>
      `${job} on ${machine} could start ${time} later, so moving it alone gains nothing.`,
    saidSwap: (machine: string, first: string, second: string) => `${machine}: ${first} now goes before ${second}.`,
    saidAlong: (job: string, machines: readonly string[]) =>
      `${job}\u2019s ${machines.length > 1 ? 'steps' : 'step'} on ${machines.join(' and ')} had to move too.`,
    drop: (end: string) => `Drop here: ${end}.`,
    earlier: (time: string) => `${time} earlier.`,
    later: (time: string) => `${time} later.`,
    level: 'The end stays the same.',
  },
  ko: {
    mine: '내 계획',
    rival: 'optimaru의 계획',
    same: '내 계획과 optimaru의 계획이 같습니다',
    you: '나',
    both: '나와 optimaru',
    me: '나',
    meToo: '나와 optimaru',
    legend: '테두리: optimaru와 순서가 다른 단계',
    filled: '내 단계에 optimaru가 나머지를 채운 계획',
    added: 'optimaru가 놓은 단계',
    turn: (k: number) => `내 ${k}번째 결정`,
    chart: (whose: string, end: string) =>
      `${whose}: 기계마다 한 줄이며 시간은 왼쪽에서 오른쪽으로 흐릅니다. 모두 끝나기까지 ${end}.`,
    hours: '시간',
    jobs: '작업. 누르면 다음 단계가 해당 기계에 놓입니다.',
    job: (job: string, next: string, from: string, then: string) =>
      `작업 ${job}. 다음 단계: ${next}, 시작 ${from}.${then}`,
    step: (machine: string, length: string) => `${machine} ${length}`,
    then: (steps: string) => ` 그다음: ${steps}.`,
    finished: (job: string, end: string) => `작업 ${job}는 ${end} 만에 끝납니다.`,
    done: (end: string) => `${end}에 끝`,
    block: (job: string, machine: string, from: string, to: string) => `${job}, ${machine}, ${from}부터 ${to}까지`,
    back: '지금까지의 마지막 단계: 되돌리기',
    decides: '끝나는 시각을 정하는 단계',
    spare: (time: string) => `${time} 늦게 시작해도 됨`,
    mark: (machine: string, a: string, b: string) => `${machine}: ${a}와 ${b}의 순서 바꾸기`,
    saidNow: (job: string, machine: string) => `${job}는 ${machine}에서 기다리지 않고 바로 시작합니다.`,
    saidWaits: (job: string, machine: string, time: string) => `${job}는 ${machine} 차례를 ${time} 기다립니다.`,
    saidIdle: (job: string, machine: string, time: string) => `${machine} 기계가 ${time} 쉰 다음 ${job}가 시작합니다.`,
    saidBlock: (block: string) => `${block}.`,
    saidDecides: (job: string, machine: string) =>
      `${job}, ${machine}: 끝나는 시각을 정하는 단계입니다. \u21c4를 누르거나 옆 단계 너머로 끌어 보세요.`,
    saidSpare: (job: string, machine: string, time: string) =>
      `${job}, ${machine}: ${time} 늦게 시작해도 됩니다. 이것만 옮겨서는 빨라지지 않습니다.`,
    saidSwap: (machine: string, first: string, second: string) =>
      `${machine}: 이제 ${first}가 ${second}보다 먼저입니다.`,
    saidAlong: (job: string, machines: readonly string[]) =>
      `${job}의 ${machines.join(', ')} 단계도 함께 옮겨야 했습니다.`,
    drop: (end: string) => `여기에 놓으면 ${end}.`,
    earlier: (time: string) => `${time} 빨라집니다.`,
    later: (time: string) => `${time} 늦어집니다.`,
    level: '끝나는 시각은 그대로입니다.',
  },
};

export type Words = (typeof t)['en'];
