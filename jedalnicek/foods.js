// Foods the app knows. One per line:
// id | name | department | kcal protein carbs fat (per 100 g raw) | weight after cooking ÷ raw | piece: unit grams | usual pack (g) | word stems it is recognised by
// Stems are written without diacritics; "=word" has to match the whole word. Liquids are marked "ml" and counted 1 ml = 1 g.
const TABLE = `
cibula|Cibuľa|zel|40 1.1 9.3 0.1|.75|ks 100||cibul
cesnak|Cesnak|zel|149 6.4 33 0.5|1|strucik 5|50|cesnak
mrkva|Mrkva|zel|41 0.9 9.6 0.2|.9|ks 80||mrkv
petrzlen|Petržlen (koreň)|zel|55 2.3 12 0.5|.9|ks 80||petrzlen koren, koren petrzlen
zeler|Zeler|zel|42 1.5 9.2 0.3|.9|||zeler
cvikla|Cvikla|zel|43 1.6 9.6 0.2|.9|ks 150||cvikl, cerven rep
zemiaky|Zemiaky|zel|77 2 17.5 0.1|.95|ks 120||zemiak, brambor, krumpl
bataty|Batáty|zel|86 1.6 20 0.1|.9|ks 250||batat, sladk zemiak
paprika|Paprika|zel|31 1 6 0.3|.85|ks 150||paprik
paradajky|Paradajky|zel|18 0.9 3.9 0.2|.9|ks 100||paradajk, rajcin, rajciak
uhorka|Uhorka šalátová|zel|15 0.7 3.6 0.1|1|ks 300||uhork, salatov uhork
cuketa|Cuketa|zel|17 1.2 3.1 0.3|.8|ks 250||cuket
baklazan|Baklažán|zel|25 1 5.9 0.2|.8|ks 300||baklazan
brokolica|Brokolica|zel|34 2.8 6.6 0.4|.9|ks 400||brokolic
karfiol|Karfiol|zel|25 1.9 5 0.3|.9|ks 700||karfiol
spenat|Špenát|zel|23 2.9 3.6 0.4|.7|||spenat
kapusta|Biela kapusta|zel|25 1.3 5.8 0.1|.85|||kapust, biel kapust
kyslakapusta|Kyslá kapusta|zel|19 0.9 4.3 0.1|.95||500|kysl kapust, kvasen kapust
por|Pór|zel|61 1.5 14 0.3|.85|ks 200||=por, =poru, =pory
tekvica|Tekvica hokkaido|zel|40 1.2 9 0.2|.85|ks 1000||tekvic, hokkaid, dyna
sampinony|Šampiňóny|zel|22 3.1 3.3 0.3|.7||250|sampinon, =huby, =hub, hriby
salat|Hlávkový šalát|zel|15 1.4 2.9 0.2|1|ks 300||salat, rukol
redkovka|Reďkovka|zel|16 0.7 3.4 0.1|1|||redkovk, redkvick
citron|Citrón|zel|29 1.1 9.3 0.3|1|ks 100||citron
jablko|Jablká|zel|52 0.3 13.8 0.2|.9|ks 160||jablk, jablc
banan|Banány|zel|89 1.1 22.8 0.3|.95|ks 120||banan
hruska|Hrušky|zel|57 0.4 15 0.1|.95|ks 170||hrusk, hrusiek
pomaranc|Pomaranče|zel|47 0.9 11.8 0.1|1|ks 180||pomaranc
mandarinka|Mandarínky|zel|53 0.8 13.3 0.3|1|ks 70||mandarin
hrozno|Hrozno|zel|69 0.7 18 0.2|1|||hrozno, =hrozna
ovocie|Lesné ovocie mrazené|mra|50 1 11 0.4|.95||300|lesn ovoc, cucoried, malin, jahod, bobul
hrasok|Hrášok mrazený|mra|75 5.5 10.5 0.5|.95||400|hrasok, hrask
fazulky|Zelené fazuľky mrazené|mra|30 1.8 5 0.2|.95||400|fazulk, zelen fazul
kurprsia|Kuracie prsia|mas|120 22.5 0 2.6|.75|||kurac prs, kurac, =kura, =kurca, kurat
kurstehna|Kuracie stehná vykostené|mas|175 18.5 0 11|.72|||kurac steh, kurac horn steh
mletemorka|Mleté morčacie|mas|150 19 0 8|.78|||mlet morc, mlet morcac mas, mlet kurac, mlet kurac mas
morka|Morčacie prsia|mas|112 24 0 1.5|.75|||morc, morcac prs, moriak
hovadzie|Hovädzie na dusenie|mas|165 21 0 9|.65|||hovadz, hovadz mas
mlete|Mleté hovädzie|mas|215 19 0 15.5|.75|||mlet, mlet mas, mlet hovadz, mlet hovadz mas
bravcove|Bravčové karé|mas|160 21 0 8|.7|||bravc, bravc mas, kare, panenk
sunka|Šunka (aspoň 90 % mäsa)|mas|110 19 1 3.5|1||100|sunk
losos|Losos|mas|200 20 0 13|.8|ks 150||losos
treska|Filé z bielej ryby|mas|80 18 0 0.7|.8||400|tresk, biel ryb, ryb file, =file, =ryba, =ryby, =rybu
vajcia|Vajcia|mli|143 12.6 0.7 9.5|.95|ks 55|550|vajc, vajec, vajic
mlieko|Mlieko polotučné|mli|47 3.4 4.8 1.5|.95|ml|1000|mliek
smotana|Smotana na varenie|mli|135 3 4 12|.95|ml|200|smotan, smotan na varen
kyslasmotana|Kyslá smotana|mli|165 3 4 15|1||200|kysl smotan
jogurt|Biely jogurt|mli|62 4.5 5 3|1||500|jogurt, biel jogurt
greckyjogurt|Grécky jogurt|mli|95 8 4 5|1||400|greck jogurt
kefir|Kefír|mli|45 3.3 4.2 1.6|1|ml|500|kefir, acidk
tvaroh|Tvaroh polotučný|mli|110 14 4 4|1||250|tvaroh
cottage|Cottage cheese|mli|98 12 3 4.5|1||180|cottage
syr|Tvrdý syr (eidam, gouda)|mli|265 28 1 17|1||200|=syr, =syra, =syry, eidam, goud, tvrd syr, cedar
mozzarella|Mozzarella|mli|250 18 1.5 19|1|ks 125|125|mozzarel, mozarel
feta|Balkánsky syr / feta|mli|265 15 2 22|1||200|feta, fety, balkan, balkan syr
parmezan|Parmezán|mli|400 35 3 28|1||100|parmez, parmaz, =grana
bryndza|Bryndza|mli|270 17 2 21.5|1||125|bryndz
cerstvysyr|Smotanový syr (typ Lučina)|mli|250 6 4 23|1||120|cerstv syr, smotanov syr, lucin, philadelph, zerve
maslo|Maslo|mli|740 0.7 0.7 82|1||250|masl
tofu|Tofu|mli|140 15 2 8.5|.9||180|tofu
chlieb|Chlieb celozrnný|pec|235 8.5 42 3|1|krajec 50|500|chlieb, chleb
rozok|Rožky|pec|280 9 54 3|1|ks 45||=rozok, =rozky, =rozkov, zeml, baget
tortilla|Tortilly|pec|300 8 50 7.5|1|ks 60|360|tortil, wrap
knacke|Knäckebrot|pec|350 10 65 3|1|ks 12|250|knack, chrumkav chlieb
gnocchi|Zemiakové gnocchi|pec|160 4 34 0.5|1.05||500|gnocc, gnoc, noky
ryza|Ryža|trv|350 7 78 0.8|2.7||1000|ryz
cestoviny|Cestoviny|trv|355 12.5 71 1.7|2.2||500|cestovin, spaget, penne, makaron, fusil, kolienk, vreten, rezanc
bulgur|Bulgur|trv|345 12 70 1.4|2.7||500|bulgur
kuskus|Kuskus|trv|355 12.5 72 1|2.5||500|kuskus
pohanka|Pohánka|trv|345 12 70 2.7|2.6||500|pohank
krupy|Jačmenné krúpy|trv|340 9 73 1.3|2.8||500|=krupy, =krup, krupk, jacmenn krup
pseno|Pšeno|trv|360 11 71 3.5|2.8||500|=pseno, =psena
polenta|Polenta (kukuričná krupica)|trv|350 8 76 1.5|4||500|polent, kukuricn krupic
krupica|Detská krupica|trv|350 11 72 1.2|1||500|krupic, detsk krupic
vlocky|Ovsené vločky|trv|370 13.5 59 7|1||500|vlock, ovsen vlock
muka|Hladká múka|trv|350 10.5 73 1.2|1||1000|=muka, =muky, =muku, hladk muk, psenicn muk, spaldov muk
struhanka|Strúhanka|trv|370 12 72 4|1||500|struhank
cervenasosovica|Červená šošovica|trv|345 24 57 1.8|2.4||500|cerven sosovic
sosovica|Šošovica|trv|335 24 54 1.5|2.3||500|sosovic, hned sosovic, zelen sosovic
cicer|Cícer v konzerve|trv|130 7.5 18 2.5|1|konzerva 240|240|cicer
fazula|Fazuľa v konzerve|trv|110 7.5 17 0.6|1|konzerva 240|240|fazul, cerven fazul, biel fazul
kukurica|Kukurica v konzerve|trv|85 2.8 16 1.2|1|konzerva 280|280|kukuric
paradajkykonz|Krájané paradajky v konzerve|trv|24 1.2 4 0.2|.85|konzerva 400|400|paradajk v konzerv, paradajk konzerv, konzerv paradajk, krajan paradajk, drven paradajk, lupan paradajk
passata|Paradajková passata|trv|32 1.5 6 0.2|.85||500|passat, pasat, paradajk pyre
pretlak|Paradajkový pretlak|trv|85 4.5 15 0.5|1||140|pretlak, paradajkov pretlak
kokosmlieko|Kokosové mlieko|trv|180 1.7 2.7 18|.95|konzerva 400|400|kokosov mliek
tuniak|Tuniak vo vlastnej šťave|trv|110 25 0 1|1|konzerva 110|110|tuniak
uhorky|Kyslé uhorky|trv|15 0.6 3 0.1|1||350|kysl uhork, sterilizovan uhork, nakladan uhork
olivy|Olivy|trv|150 1 1 15|1||200|=olivy, =oliv
orechy|Vlašské orechy|trv|670 15 11 65|1||100|orech, vlassk orech
arasidove|Arašidové maslo|trv|610 25 15 50|1||350|arasidov masl, orieskov masl
tahini|Tahini|trv|625 20 13 55|1||250|tahin
semienka|Slnečnicové semienka|trv|600 21 14 51|1||100|semienk, slnecnicov semienk, slnecnic
chia|Chia semienka|trv|450 17 8 31|1||200|=chia, chia semienk
hrozienka|Hrozienka|trv|305 3 74 0.5|1||200|hrozienk
med|Med|trv|320 0.3 80 0|1||500|=med, =medu
kakao|Kakao|trv|355 21 14 21|1||100|kaka
dzem|Džem|trv|160 0.5 38 0|1||300|dzem, lekvar, marmelad
cukor|Cukor|trv|400 0 100 0|1||1000|cukor, cukr
olej|Olej|trv|884 0 0 100|1|ml|1000|olej, olivov olej, repkov olej, slnecnicov olej
voda|Voda|voda|0 0 0 0|.9|ml||=voda, =vody
`;

export const DEPTS = [
  ['zel', 'Zelenina a ovocie'], ['mas', 'Mäso a ryby'], ['mli', 'Mliečne a vajcia'],
  ['pec', 'Pečivo'], ['trv', 'Trvanlivé'], ['mra', 'Mrazené'],
];

export const FOODS = new Map(TABLE.trim().split('\n').map(line => {
  const [id, name, dept, nut, cook, unit, pack, stems] = line.split('|');
  const [kcal, p, c, f] = nut.split(' ').map(Number);
  const [u, g] = unit.split(' ');
  return [id, {
    id, name, dept, kcal, p, c, f, cook: +cook,
    ml: u === 'ml', unit: u && u !== 'ml' ? u : '', piece: +g || 0, pack: +pack || 0,
    stems: stems.split(',').map(s => s.trim().split(' ')),
  }];
}));

// Seasoning is always taken as being at home: it has no amount and no calories.
export const SPICES = `sol, soli, soľou, korenie, korenia, rasc, majoran, kurkum, kari, kary, skoric, oregan, bazalk, tymian, rozmarin,
  mlet paprik, sladk paprik, udena paprik, paprik mlet, chilli, cili, muskat, bobkov, vanilk, zazvor, petrzlenov vnat, petrzlen vnat, petrzlen, pazitk, kopor, koriander,
  horcic, ocot, octu, sojov omack, bujon, vyvar, prask do peciv, prasok do peciv, kyprici, sod, drozdi, bylin`
  .split(',').map(s => s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(' ')).filter(s => s[0]);

// Shown as quick buttons in Zásoby.
export const COMMON = ['vajcia', 'mlieko', 'maslo', 'jogurt', 'syr', 'tvaroh', 'chlieb', 'zemiaky', 'cibula', 'cesnak', 'mrkva', 'paprika',
  'paradajky', 'jablko', 'banan', 'kurprsia', 'mlete', 'ryza', 'cestoviny', 'vlocky', 'muka', 'olej', 'paradajkykonz', 'cicer', 'fazula', 'cervenasosovica', 'hrasok'];
