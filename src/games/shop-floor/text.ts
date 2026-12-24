// Shop Floor's texts for the shell and for the "about this problem" section of its page. The title, the pitch and the
// textbook name are in the catalog. English and Korean are changed together.
import type { GameText } from '@/lib/game';

export const text: GameText = {
  build: {
    en: 'Tap a job: its next step goes to its machine, behind what is already there.',
    ko: '작업을 누르면 다음 단계가 해당 기계의 맨 뒤에 놓입니다.',
  },
  polish: {
    en: 'Only the outlined steps decide when everything is done. Tap \u21c4 to swap two of them.',
    ko: '테두리가 있는 단계만 끝나는 시각을 정합니다. \u21c4를 누르면 두 단계의 순서가 바뀝니다.',
  },
  measure: { en: 'Everything done after', ko: '모두 끝나기까지' },
  about: {
    en: [
      'A workshop has a saw, a drill, a press and a welder, and a handful of jobs to finish today. Every job takes the machines in a sequence of its own, and a machine does one thing at a time. Where two jobs want the same machine, who goes first? Print shops, foundries, laboratories and repair docks answer this every morning. In textbooks it is job shop scheduling.',
      'Each choice is small, and they multiply. Four jobs can pass one machine in 24 orders, so four machines give 331,776 combinations; ten jobs on ten machines give about 4 followed by 65 zeros. Simple rules, such as the shortest step first, never leave a machine idle while something waits for it, and still end late, because a machine that waits a little for the right job is sometimes the better choice. One chain of steps, each starting the moment another ends, decides when everything is done. Working faster anywhere outside that chain gains nothing.',
      'optimaru makes a first plan and then changes the order a little, tens of thousands of times: two steps trade places, or one moves elsewhere, and the steps are placed again as early as the new order allows. Now and then it goes on from a plan that ends later, because the way to a better one can lead through a worse one. It keeps the best plan it has seen. It does not prove that none ends earlier, which is why this page says "optimaru\'s answer".',
    ],
    ko: [
      '작업장에 절단기, 드릴, 프레스, 용접기가 있고 오늘 끝내야 할 작업이 몇 개 있습니다. 작업마다 기계를 거치는 순서가 다르고, 기계는 한 번에 하나만 처리합니다. 두 작업이 같은 기계를 써야 할 때 누가 먼저일까요? 인쇄소, 주조 공장, 실험실, 정비소가 아침마다 이 질문에 답합니다. 교과서에서는 잡숍 스케줄링이라고 부릅니다.',
      '선택 하나하나는 작지만 곱해지면 커집니다. 작업 네 개가 기계 하나를 지나는 순서는 24가지이므로 기계가 네 대면 331,776가지이고, 작업 열 개와 기계 열 대면 4 뒤에 0이 65개 붙는 수가 됩니다. 짧은 단계부터 처리하기 같은 간단한 규칙은 기다리는 일이 있는 한 기계를 놀리지 않지만 그래도 늦게 끝납니다. 알맞은 작업이 올 때까지 기계를 잠시 비워 두는 편이 나을 때가 있기 때문입니다. 앞 단계가 끝나는 순간 다음 단계가 시작되는 한 줄의 사슬이 전체가 끝나는 시각을 정합니다. 그 사슬 밖의 일은 아무리 빨리 해도 달라지는 것이 없습니다.',
      'optimaru는 먼저 계획 하나를 만든 다음 순서를 조금씩 바꾸는 일을 수만 번 되풀이합니다. 두 단계를 맞바꾸거나 하나를 다른 자리로 옮기고, 새 순서에서 가능한 한 일찍 시작하도록 단계를 다시 놓습니다. 더 나은 계획으로 가는 길이 더 늦은 계획을 지나기도 하므로, 가끔은 더 늦게 끝나는 계획에서 이어 갑니다. 그러면서 그동안 본 가장 좋은 계획을 간직합니다. 더 일찍 끝나는 계획이 없다는 것을 증명하지는 않습니다. 그래서 이 페이지는 "optimaru의 답"이라고 부릅니다.',
    ],
  },
  next: {
    text: {
      en: 'Next step up: a whole company, where production, the store and the trucks each want a different week.',
      ko: '다음 단계는 회사 전체입니다. 생산과 창고, 배송이 저마다 다른 일정을 원합니다.',
    },
    label: { en: 'Plan the whole company', ko: '회사 전체 계획하기' },
    path: 'whole-works/',
  },
};
