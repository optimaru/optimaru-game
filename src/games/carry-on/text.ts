// Carry-On's texts for the shell and for the "about this problem" section of its page. The title, the pitch and
// the textbook name are in the catalog; the words on the board are in words.ts. English and Korean are changed
// together.
import type { GameText } from '@/lib/game';

export const text: GameText = {
  build: {
    en: 'Tap a thing to put it in the bag. Get as many points as the weight limit allows.',
    ko: '물건을 눌러 가방에 넣으세요. 무게 제한 안에서 점수를 가장 많이 담으면 됩니다.',
  },
  // The board says more after a move (tellChange in words.ts); this one has to be true of any finished answer.
  polish: {
    en: 'Tap something in the bag to take it out, and put in something worth more.',
    ko: '가방에 든 물건을 눌러 꺼내고, 그 자리에 더 값진 물건을 넣어 보세요.',
  },
  measure: { en: 'Points in the bag', ko: '가방에 담은 점수' },
  // What it says of the boards is what the generator makes sure of (model.ts): taking the most value per kilo first
  // never packs the best bag.
  about: {
    en: [
      'A cargo plane has a weight limit, and more freight is waiting than it can lift. A budget has a ceiling, and there are more projects than it can pay for. Wherever one limit meets a list of things that each have a size and a worth, somebody has to choose what comes along. This is the knapsack problem, named after the hiker who packs for a trip.',
      'The obvious way is to take the things with the most points per kilo first. It is a good rule, and on these boards it always falls short of the best bag, because it leaves room at the end that nothing fits into. To use that room you have to give up something good for other things that fill the bag better together. Trying every combination still works for 14 things: there are 16,384. But every further thing doubles that number, and for 60 things it has 19 digits.',
      'optimaru packs its first bag by exactly that rule. Then it changes the bag in small steps and remembers the best one it has seen. It puts a thing in or takes one out, trades one for another, and now and then empties a part of the bag and packs it again. The trades you make on this page are among its own moves.',
      'The engine gives no proof that its answer is the best one. A bag this small can be checked, though. When a board is over, this page works out the most points that fit within the limit, exactly and with a method of its own. "No better bag" over the bag means that this check was made. Real choices have more to them: several limits at once, things that have to come along, things that are only useful together. The engine\'s knapsack use case takes those rules too.',
    ],
    ko: [
      '화물기에는 무게 제한이 있고, 실어야 할 화물은 늘 그보다 많습니다. 예산에는 한도가 있고, 하고 싶은 사업은 그보다 많습니다. 한도는 하나인데 크기와 가치가 제각각인 후보가 넘치면 무엇을 가져갈지 골라야 합니다. 이것이 배낭 문제입니다. 여행 짐을 꾸리는 사람의 배낭에서 이름을 따왔습니다.',
      '가장 먼저 떠오르는 방법은 1 kg당 점수가 높은 물건부터 담는 것입니다. 좋은 방법이지만 이 사이트의 문제에서는 항상 가장 좋은 가방에 못 미칩니다. 마지막에 아무것도 들어가지 않는 자리가 남기 때문입니다. 그 자리를 살리려면 괜찮은 물건을 포기하고, 가방을 더 알차게 채우는 다른 물건들로 바꿔야 합니다. 물건이 14개라면 모든 조합이 16,384가지이니 전부 확인할 수 있습니다. 하지만 물건이 하나 늘 때마다 조합은 두 배가 되어, 60개면 19자리 수가 됩니다.',
      'optimaru도 바로 그 방법으로 첫 가방을 쌉니다. 그런 다음 가방을 조금씩 바꿔 가며 지금까지 본 가장 좋은 가방을 기억합니다. 물건을 하나 넣거나 빼고, 하나를 다른 하나와 바꾸고, 가끔은 가방의 일부를 비웠다가 다시 채웁니다. 이 페이지에서 물건을 바꿔 넣는 동작은 엔진도 똑같이 씁니다.',
      '엔진은 자기 답이 가장 좋다고 증명해 주지 않습니다. 하지만 이 정도로 작은 가방은 확인할 수 있습니다. 문제가 끝나면 이 페이지가 무게 제한 안에서 얻을 수 있는 가장 높은 점수를 자체 방법으로 정확히 계산합니다. 가방 위에 "더 나은 가방 없음"이라고 나오면 그 확인을 마쳤다는 뜻입니다. 실제 선택에는 조건이 더 많습니다. 한도가 여러 개일 수 있고, 꼭 가져가야 하는 물건이나 함께 있어야 쓸모 있는 물건도 있습니다. 엔진의 배낭 유스케이스는 이런 조건도 함께 다룹니다.',
    ],
  },
  next: {
    text: {
      en: 'Next step up: every box has a shape too, and they all share one truck floor.',
      ko: '다음 단계에서는 상자마다 모양이 있고, 모두 트럭 바닥 하나에 들어가야 합니다.',
    },
    label: { en: 'Play Load Up', ko: '짐 싣기 플레이하기' },
    path: 'load-up/',
  },
};
