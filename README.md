# Rodinný rozpočet

Appka do telefónu pre dvoch ľudí: ukazuje, koľko peňazí zostáva do ďalšej výplaty a koľko sa dá minúť na deň. Bežné výdavky sa zapisujú, pravidelné platby odškrtávajú. Na iPhone sa pridá na plochu ako vlastná appka (PWA) a funguje aj bez internetu.

- **Hosting:** GitHub Pages (tento repozitár, len kód – žiadne dáta).
- **Dáta a prihlásenie:** Firebase (Firestore + Authentication). Pustí dnu iba e-maily uvedené v pravidlách Firestore.

## Nastavenie Firebase (raz, cca 10 minút)

1. Otvor <https://console.firebase.google.com> → **Create a project** → názov napr. `rodinny-rozpocet` → Google Analytics môžeš vypnúť.
2. **Build → Authentication → Get started → Sign-in method → Email/Password** → zapnúť (Enable) → Save.
3. **Authentication → Users → Add user** – pridaj seba aj manželku (e-mail + heslo).
4. **Authentication → Settings → User actions** – vypni **Enable create (sign-up)**, aby si nikto iný nemohol založiť účet.
5. **Build → Firestore Database → Create database** → lokalita `europe-west` (alebo `eur3`) → **production mode**.
6. **Firestore Database → Rules** – vlož obsah súboru [`firestore.rules`](firestore.rules), nahraď `TVOJ_EMAIL` a `EMAIL_MANZELKY` vašimi e-mailmi (malými písmenami) → **Publish**.
7. **Project settings (ozubené koliesko) → Your apps → Web (`</>`)** → zaregistruj appku → skopíruj objekt `firebaseConfig` a vlož ho do [`firebase-config.js`](firebase-config.js) namiesto `null`.

Hodnoty vo `firebase-config.js` nie sú tajné – dáta chráni prihlásenie a pravidlá z bodu 6.

## GitHub Pages

**Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**. Appka potom beží na `https://<používateľ>.github.io/<repozitár>/`.

## Prvé spustenie

1. Otvor adresu appky v Safari na iPhone a prihlás sa.
2. **Nastavenia → Záloha a import** – vlož text zálohy s položkami a ťukni dvakrát na **Importovať**.
3. **Zdieľať → Pridať na plochu**. Odteraz spúšťaj appku ikonou **Rozpočet**.

## Úpravy kódu

- Po každej zmene súborov zvýš `VERSION` v [`sw.js`](sw.js), aby si telefóny stiahli novú verziu (prejaví sa pri ďalšom otvorení appky).
- Knižnica Firebase je pribalená vo `vendor/firebase.js`. Nová verzia: `npm install && npm run build`.
- Ikona: `python3 tools/icon.py`.

## Ako sa ráta zostatok

Obdobie trvá od dňa výplaty do dňa pred ďalšou výplatou (deň sa nastavuje v Nastaveniach).

**Zostáva = príjmy + príjmy navyše − pravidelné platby − 1/12 ročných platieb (dá sa vypnúť) − bežné výdavky v období.**

Ročnú platbu odškrtnutú v období appka odráta z toho obdobia celú, namiesto jej 1/12.

Na deň = zostatok ÷ počet dní do ďalšej výplaty.

## Peňaženky a účty

Pri každom zápise sa vyberie, z ktorého účtu alebo peňaženky peniaze idú, a jeho zostatok sa podľa toho zmení. Výber z bankomatu presunie peniaze z účtu do peňaženky. Zostatky sa do sumy „Zostáva“ nepočítajú.

Pravidelná platba má priradený účet alebo peňaženku (vyberie sa pri prvom odškrtnutí alebo cez ceruzku) a pri odškrtnutí sa odráta odtiaľ. Zrušenie odškrtnutia vráti presne tú istú sumu.

Platba, ktorá má zadaný deň aj účet, sa v ten deň odškrtne sama. Appka nemá vlastný server, preto to spraví prvý telefón, na ktorom sa v ten deň (alebo neskôr) otvorí; vynechané dni dobehne. Všetko prebehne v jednej transakcii spolu s posunutím `settings/auto`, takže dva telefóny naraz platbu neodrátajú dvakrát. Platba bez účtu, s nulovou sumou alebo so zadaným už uplynutým dňom ostáva na ručné odškrtnutie. Na „Zostáva“ odškrtnutie mesačnej platby nemá vplyv, tam je platba započítaná od začiatku obdobia. Zadanie mesačného príjmu stav účtu nemení – na to slúži **Pripísať**.

## Štruktúra dát (Firestore)

| Cesta | Obsah |
|---|---|
| `items/{id}` | pravidelná platba alebo príjem: `name`, `amount`, `group` (`prijem`, `nutne`, `predplatne`, `uvery`, `rocne`), `order`, `month`, `day` (deň v mesiaci 1–31, kedy platba odchádza; v kratšom mesiaci posledný deň), voliteľne `next: {amount, from: "RRRR-MM"}` – nová suma platná od daného obdobia, a `per: {"RRRR-MM": suma}` – suma len pre jedno obdobie. Príjem sa od obdobia 2027-01 zadáva za každé obdobie zvlášť: kým nie je v `per`, ráta sa 0 €. Odkiaľ sa platba platí: `acc` (id účtu, prázdne = neodrátať) alebo `pay: cash` a `who`; bez nich sa appka spýta pri odškrtnutí |
| `settings/main` | `payday` (1–28), `reserve` (odkladať na ročné platby) |
| `periods/{RRRR-MM}/tx/{id}` | zápis v období: `amount`, `type` (`out` výdavok, `in` príjem navyše, `atm` výber z bankomatu, `stash`/`unstash` odložená hotovosť, `save`/`unsave` pripísané na účet / odpísané z účtu), `cat`, `note`, `date`, `by`, `at`. Odkiaľ peniaze idú: `acc` (id účtu) alebo `pay: cash` (peňaženka) a `who` (0/1, čie to je). Zápis bez `acc` a `pay` vznikol pred účtami a nemení žiadny zostatok |
| `periods/{RRRR-MM}/paid/{itemId}` | pravidelná alebo ročná platba odškrtnutá v období: `by`, `at` a ak sa odrátala, aj `amount` a `acc` alebo `pay: cash` a `who`; `auto: true` = odškrtla sa sama |
| `settings/auto` | `upTo` (RRRR-MM-DD) – posledný deň, za ktorý sa platby odškrtli samé |
| `periods/{RRRR-MM}/skip/{itemId}` | mesačná platba vypnutá v období (neráta sa) |
| `cash/main`, `cash/main2`, `cash/stash` | `cents` – peňaženka prvej a druhej osoby, spoločná odložená hotovosť |
| `cash/{id účtu}` | `cents` – zostatok na účte. `cash/save` a `cash/save2` sú prvé účty oboch osôb (predtým sporenie) |
| `settings/accounts` | `list: [{id, who, name, gone}]` – účty v bankách; `gone` = zmazaný, zostáva len kvôli starým zápisom |
| `settings/people` | `names` (mená dvoch osôb), `slots` (uid → 0/1, kto je kto) |
| `trash/{id}` | zmazaná položka alebo zápis na 30 dní: `path`, `data`, `kind` (`item`/`tx`), `label`, `by`, `at`; obnovenie vráti `data` na `path` |

# Jedálniček

Druhá appka v tomto repozitári, v priečinku [`jedalnicek/`](jedalnicek): navrhuje celodenný jedálniček pre dvoch dospelých a malé dieťa, ku každému jedlu dá recept so surovinami, eviduje zásoby doma a robí nákupný zoznam. Adresa je `https://<používateľ>.github.io/<repozitár>/jedalnicek/`. Používa tú istú databázu, prihlásenie aj pravidlá Firestore ako rozpočet, netreba nič nastavovať. Na iPhone sa pridáva na plochu zvlášť a má vlastnú ikonu.

- **Kalórie:** denný cieľ sa ráta z váhy, výšky, veku a pohybu (Mifflin–St Jeor), dieťa má orientačnú potrebu svojho veku. Deň sa delí 25 % raňajky, 10 % desiata, 30 % obed, 10 % olovrant, 25 % večera a množstvá v recepte sa prepočítajú tak, aby každý dostal porciu podľa svojho cieľa.
- **Plán:** každé jedlo sa varí raz na 2 až 3 dni. Plánovač neopakuje jedlá zhruba mesiac, strieda druhy mäsa a prílohy, dá do týždňa rybu a strukoviny, najviac dvakrát červené mäso, nedáva veľa varenia na jeden deň a prednostne použije to, čo je doma.
- **Hotovo** odráta suroviny zo zásob, odškrtnutie v nákupe ich do zásob pridá.
- **Osobné údaje** (váha, výška, vek) sa zadávajú v appke a sú len vo Firestore, v kóde nie sú.
- Recepty sú vlastné, písané pre túto appku. Ďalšie sa pridávajú v appke cez **Recepty → Pridať vlastný**.

Súbory: `foods.js` potraviny a ich hodnoty na 100 g, `recipes.js` recepty (množstvá na 4 porcie), `plan.js` výpočty a plánovač bez obrazovky, `app.js` obrazovky. Kontrola receptov a výpočtov: `npm test`. Po zmene súborov zvýš `VERSION` v `jedalnicek/sw.js` a `BUILD` v `jedalnicek/app.js`; pri zmene `store.js`, `firebase-config.js` alebo `vendor/firebase.js` zvýš verziu oboch appiek.

| Cesta | Obsah |
|---|---|
| `jedlo_nastavenia/main` | `people` (traja: `name`, `sex` `f`/`m`/`d`, `kg`, `cm`, `age`, `act`, `goal`, voliteľne `custom` kcal), `exclude` (čo sa neje), `banned` (recepty, ktoré sa nenavrhujú) |
| `jedlo_plan/{RRRR-MM-DD_S}` | jedno varenie: `slot` (`R` raňajky, `D` desiata, `O` obed, `L` olovrant, `V` večera), `start`, `days`, `r` (recept), `cooked`, `used` (čo sa odrátalo zo zásob) |
| `jedlo_zasoby/{potravina}` | `g` gramy, `null` = je toho dosť; `soon` = minúť čo najskôr; veci mimo databázy potravín majú `name` |
| `jedlo_kosik/{potravina}` | kúpené `g`, alebo vlastná položka `name` a `done` |
| `jedlo_recepty/{id}` | vlastný recept: `name`, `slots`, `ing` (na 4 porcie), `steps`, `text`, `portions`, `keep`, `total` |
