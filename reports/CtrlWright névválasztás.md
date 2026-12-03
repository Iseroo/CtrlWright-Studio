# Névkutatás a makróbillentyűzethez (választott név: CtrlWright)

**Az ajánlott név: Nonagrid, a desktop alkalmazásé pedig Nonagrid Studio.** A latin *nona-* (kilenc, mint a *nonagon* szóban) és az angol *grid* összetétele szó szerint azt mondja ki, ami a 3x3-as billentyűmező. Egyformán illik egy fejlesztői és egy Dungeon Master kiegészítőhöz, és nincs köze a forgatógombhoz. A 2026-12-03-án futtatott ellenőrzések szerint a .com, .io és .dev domain nincs regisztrálva, nincs ilyen nevű GitHub felhasználó vagy szervezet, npm vagy PyPI csomag, sem YouTube handle, és egyetlen weboldal sem használja a pontos kifejezést ([Verisign RDAP](https://rdap.verisign.com/com/v1/domain/example.com), [rdrr.io: a legközelebbi találat csak egy R függvény](https://rdrr.io/github/MHenderson/funcgeo/src/R/nonet.R)). A kutatók összesen nagyjából 300 nevet generáltak négy irányban, és **a többség már az első szűrőn elbukott, mert a .com domain foglalt volt.** A rövid, „szép” kitalált szavak piaca gyakorlatilag elfogyott. A kiválasztott név mellett egy programozói és egy D&D irányú tartalék is van: **Commitstroke** (fejlesztő) és **Keycantation** (DM). A fő fenntartás minden jelöltre ugyanaz: **védjegyadatbázist és közösségimédia-handle-t egyik kutató sem tudott ellenőrizni**, ezért a végleges döntés előtt a jelentés végén található kézi ellenőrzőlistát le kell futtatni.

## Négy szűrőn ment át minden jelölt, kettőn egyik sem

Minden kutató ugyanazt a gépi szűrősort futtatta. A **.com, .io és .dev domaineket** a hivatalos registry-k RDAP végpontján kérdezték le (404 = nincs regisztráció, 200 = foglalt), ellenőrző lekérdezésekkel validálva ([Identity Digital RDAP](https://rdap.identitydigital.services/rdap/domain/github.io), [Google Registry RDAP](https://pubapi.registry.google/rdap/domain/web.dev)). Ezen felül nézték a GitHub felhasználót vagy szervezetet és a névvel egyező repókat, az [npm registryt](https://registry.npmjs.org/) és a [PyPI-t](https://pypi.org/pypi/example/json), majd a túlélőkre pontos kifejezéses webes keresést futtattak. A „létezik” kritérium szigorú volt: **egy regisztrált, de üres .com is kizáró ok**, mert a felhasználó kérése szerint a név semmilyen weboldalon nem létezhet.

Az eredmény kijózanító. Az absztrakt irányban 44 jelöltből 22 azonnal kiesett a foglalt .com miatt. A rövid, kétszótagú kitalált szavaknál **103-ból csak 19-nek volt szabad a .com-ja**, és ezek is csak mássalhangzóra végződő, kevésbé „szép” formák voltak. A blendelt irányban szinte minden sima angol összetétel (cuedeck, keydeck, macrogrid, tapdeck) foglalt volt. Az egyetlen igazán termékeny minta a ritkább morfémáké: *nona-*, *-acro*, *-cantation*, *-mancer*, *-stroke*.

Két dolgot egyik kutató sem tudott gépileg ellenőrizni. A **védjegyadatbázisok** (USPTO, EUIPO TMview, WIPO Global Brand Database) JavaScript alkalmazások, a USPTO a scriptelt lekérdezésre HTTP 405-öt adott. A **közösségimédia-handle-ök** (X, Instagram, TikTok, Reddit) bejelentkezési fal mögött vannak, a Reddit minden névre 403-at adott, még egy biztosan létező felhasználóra is. A YouTube handle-öket csak a blendelt irányban nézték meg, és ott ez négy jelöltet ki is ejtett (Nonacue, Nonatile, Nonacro, Keynona). A webes keresés egyetlen, USA-központú indexen futott, és ahol két nevet VAGY-gyal kötöttek össze, ott a „nulla találat” gyengébb bizonyíték. **A „tiszta” itt tehát azt jelenti: minden lefuttatható ellenőrzésen átment, nem pedig jogilag szabad.** A domainek állapota pillanatfelvétel 2026-12-03-ról.

## A programozói lista: a „-stroke” utótag adta a legtisztább neveket

A fejlesztői irány neve egyetlen gombnyomásra lefutó git- vagy build-műveletet sugall. A *keystroke* mintájára képzett nevek mind tiszták voltak, a „-smith” és „-wright” összetételek többségének viszont foglalt volt a .com-ja (Bindsmith, Macrowright, Chordwright, Strokesmith). A Hotkeysmith tiszta registry-eredmény ellenére is kiesett, mert szinte azonos a [Keysmith](https://keysmith.app/) nevű macOS gyorsbillentyű-alkalmazással.

| Rang | Név | Jelentés | Megjegyzés |
|---|---|---|---|
| 1 | **Commitstroke** | commit + keystroke: egy gomb = egy commit | Nincs hasonló név; a keresés csak általános git-dokumentációt adott ([példa](https://gitextensions.readthedocs.io/en/latest/commit/)) |
| 2 | **Ctrlwright** | Ctrl + -wright (mesterember) | Kimondva „control-right”, ami egyben a Ctrl+Jobbra billentyűkombináció is |
| 3 | **Shipstroke** | „ship it” + keystroke | Rövid, de hajózási szakszónak hangzik (*strake*) |
| 4 | **Buildstroke** | build + keystroke | Csak egy p5.js függvénynév hasonlít rá ([p5js.org](https://p5js.org/reference/p5/buildStrokeShader/)), ez nem márka |
| 5 | **Compilomancer** | compile + -mancer (a buildek varázslója) | Erős fejlesztői karakter, enyhe fantasy-ízzel, de 5 szótag |
| 6 | **Hotglyph** | hotkey + glyph | Utal a 240x240-es kijelző ikonjaira |
| – | Deploystroke, Mergestroke, Scriptstroke, Cmdstroke, Deploymancer | tartalékok | A Deploymancer közel van a [Deployman](https://rubygems.org/gems/deployman) Ruby gemhez |
| óvatosan | Cmdwright, Shortcutry, Shortcutlet | | Egy hangra vannak a Codewright szerkesztőtől ([Scribd](https://www.scribd.com/document/99009652/Codewright-Manual)), a [Shortcutty](https://www.producthunt.com/products/shortcutty/reviews) launchertől, illetve a [Shortlet](https://addons.mozilla.org/nl/firefox/addon/shortlet) bővítménytől |

A **Commitstroke** a legjobb fejlesztői név. Egyetlen, minden programozó által ismert szóra épül, kimondva egyértelmű a helyesírása, és a „Commitstroke Studio” természetesen hangzik. Egy gyengesége van: a commit csak egy a sok lehetséges makró közül, így a név szűkebbnek hat, mint amit az eszköz tud.

## A D&D lista: a varázslatos utótagok tiszták, a WotC-kifejezéseket kerülni kell

A Dungeon Master irányban a „-cantation” (incantation), a „grimoire” és a „thaumaturge” alapú nevek mind tisztának bizonyultak. A két valódi szóból álló összetételek (Spellstack, Castkey, Dicewright, Rollcaster) .com-ja viszont jellemzően foglalt volt. Az Encounterpad kiesett, mert túl közel van az [Encounter+](https://apps.apple.com/app/id1170693487) VTT alkalmazáshoz, amely pont kezdeményezést és HP-t követ a GM-eknek.

| Rang | Név | Jelentés | Megjegyzés |
|---|---|---|---|
| 1 | **Keycantation** | key + incantation: minden gombnyomás egy varázsige | A legjobb kiejthetőség („key-can-TAY-shun”). Egyetlen közeli találat a LilyPond „KeyCancellation” kifejezése ([lilypond.org](https://lilypond.org/doc/v2.24/Documentation/internals/keycancellation)), ami más terület |
| 2 | **Grimokey** | grimoire + key | Rövid és ütős; félreolvasható „grim-OK-ey”-nek |
| 3 | **Lairkey** | lair action + key: a DM lair-akció gombja | A „lair action” általános játékszó, nem WotC-védjegy |
| 4 | **Initiapad** | initiative + pad: kezdeményezéskövető | Egyértelmű DM-funkció; távoli rokona a Cherry INITIAL és az iKey billentyűzet ([Wikipedia](https://wikipedia.com/wiki/IKey)) |
| 5 | **Thaumakey** | thaumaturgy + key | A „thaumaturge” kevésbé ismert szó angolul; van egy *The Thaumaturge* nevű játék ([G2A](https://www.g2a.com/en/the-thaumaturge-pc-steam-key-global-i10000503081001)) |
| 6 | **Tomekeys** | tome + keys | Hangzásra „Tom Keys”, mint egy személynév |
| óvatosan | Cantripad, Cantripress | cantrip + pad / press | Van egy [Cantrip](https://www.producthunt.com/products/cantrip/launches) weboldal-építő és egy [cantrip](https://www.tindie.com/products/distropolis/cantrip-usb-c-to-trs-a-midi-adapter-cantrip) nevű DIY USB-MIDI adapter a Tindie-n |
| óvatosan | Lairpad | lair + pad | Közel van az [LPAD](https://demo.gitea.com/lunny/qmk_firmware/src/commit/d079372580c2c731d300b43f38e9d46fd3c7655b/keyboards/laneware/lpad) QMK makróbillentyűzethez |

A D&D iránynál jogi korlát is van. A [Wizards Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy) kizárja a WotC védjegyeinek és logóinak használatát (D&D logó, az „&” jel, DMsGuild), és kifejezetten kimondja, hogy ha egy jel hiányzik a listáról, az nem jelent lemondást. **Sem a névben, sem a marketingben ne szerepeljen** a „Dungeons & Dragons”, a „D&D”, a „Dungeon Master”, a „Beholder”, a „Mind Flayer”, a „Forgotten Realms” vagy más jellegzetes WotC-szörnynév ([EN World összefoglaló, másodlagos forrás](https://www.enworld.org/goto/post?id=8918544)). A „cantrip”, „initiative”, „grimoire” és „spell slot” általános szavak, más rendszerek is szabadon használják. Termékleírásban biztonságosabb a „GM / game master accessory” megfogalmazás.

## Az absztrakt és a blendelt irány: a jelentés többet ér a hangzásnál

A **blendelt** irány hozta a legjobb általános nevet. A **Nonagrid** (nine-grid) és a **Tilacro** (tile + macro) kapott külön, egynevű keresést is, és egyikre sem volt pontos találat ([Tilaco faluként jött elő](https://Citypopulation.de/en/mexico/queretaro/landa_de_matamoros/220100048__tilaco/)). Mindkettőnél szabad a .com/.io/.dev, a GitHub, az npm, a PyPI és a YouTube. A Keyacro, Gridacro és Deckacro is tiszta, de ezeket csak csoportos kereséssel nézték, és kimondva a határuk elmosódik („key-acro”). A „-deck” végű nevek (Nonadeck) a Stream Deck, Loupedeck és [DeepDeck](https://www.crowdsupply.com/deepsea-developments/deepdeck) zsúfolt névterébe esnek. A „cue” végűek a Corsair iCUE-hoz kerülnek közel, a „launch” kezdetűek a Novation Launchpadhez.

A **rövid kitalált** szavak közül a **Tapnor** a legtisztább: a GitHub API is megerősítette, hogy szabad, és csak egy norvég halcsapda-gyártó áll közel hozzá ([Trapnor AS](https://21st.ai/en/companies/747616/no/samuelsberg/manufacture-of-textiles/org-number-824370842-trapnor-as/summary)). A Tapkor és a Klakvo is tiszta. Magyar szemmel a „tap” a „tapi/tapogat” szlengre emlékeztethet, a Tapkor pedig „táp-kör”-ként olvasható, ami ártalmatlan és technikai hangzású. A Kevtap, Tapdro, Tikdro és Tokdro kiesett, mert egy betűre van a [keytap](https://docs.rs/keytap) Rust crate-től, a TapDrop játéktól, illetve csalásgyanús TikTok-eszközöktől ([MalwareTips](https://malwaretips.com/blogs/?p=402339)).

Az **absztrakt** (Kodak/Zapier stílusú) nevek közül a **Strakzo** a legerősebb: kemény, gyors hangzás, minden registry szabad, és nincs gyógyszer- vagy kriptó-iker. A Juvoq és Klevzo gyógyszermárkákra hasonlít ([Juvmo](https://www.drugs.com/juvmo.html)), a Zibrak cseh/lengyel nyelven koldust jelent ([Wikipedia](https://en.wikipedia.org/wiki/Zebrak)), a Zoxkey egy betűre van a [NoxKey](https://alternativeto.net/software/noxkey/about/) fejlesztői eszköztől. **A Vuktra magyar felhasználónak külön figyelmeztetés**: a „Vuk” a Fekete István-féle rókakölyök miatt erős hazai asszociáció ([a név jelentése: farkas](https://en.wikipedia.org/wiki/Vuk_(name))). Az absztrakt nevek közös gyengéje, hogy semmit nem mondanak a makróbillentyűzetről, ezért a felhasználó „makróbillentyűzet-szerű, könnyen megjegyezhető angol név” feltételét rosszabbul teljesítik, mint a blendelt vagy a tematikus nevek.

## A rangsor: miért a Nonagrid az első

A rangsor három szempontot mérlegelt: mennyire „makróbillentyűzet-szerű” a név, mennyire jegyezhető meg angolul, és milyen erős a tisztasági bizonyíték (egynevű keresés, közeli márka hiánya). A „Studio” utótag mind a nyolc névvel természetesen olvasható, és a kutatók egyöntetűen azt javasolják, hogy a hardver és az alkalmazás **ugyanazt a nevet** viselje (pl. Nonagrid + Nonagrid Studio).

| Rang | Név | Irány | Miért itt |
|---|---|---|---|
| 1 | **Nonagrid** / Nonagrid Studio | blendelt, semleges | Leírja a 3x3-as rácsot, mindkét közönségnek jó, egynevű keresés és YouTube is tiszta |
| 2 | **Keycantation** / Keycantation Studio | D&D | A legemlékezetesebb szójáték, a kutatók 5/5-re értékelték |
| 3 | **Commitstroke** / Commitstroke Studio | programozói | Egyértelmű fejlesztői jelentés, kimondva is egyértelmű a helyesírása |
| 4 | **Tilacro** | blendelt | Egynevű keresés tiszta, rövid; a „macro” kapcsolat kevésbé nyilvánvaló |
| 5 | **Ctrlwright** | programozói | Okos kettős jelentés, de leírva szokatlan |
| 6 | **Grimokey** | D&D | Rövid, de csoportos keresésből jött |
| 7 | **Tapnor** | rövid kitalált | GitHub megerősítve szabad; jelentése csak a „tap” |
| 8 | **Strakzo** | absztrakt | Ütős, de nem makróbillentyűzet-szerű |

A Nonagrid ellen az szól, hogy a „nona-” előtag nem minden angol anyanyelvűnek ismerős. Viszont a *nonagon* révén felismerhető, és a „grid” azonnal megmagyarázza a nevet. Ha a felhasználó egyértelműen egy közönséget céloz, a Keycantation (DM) vagy a Commitstroke (fejlesztő) erősebb választás. A Keycantation ráadásul a fejlesztőknek is működik, mert a „macro mint varázsige” metafora mindkét világban érthető.

### Kézi ellenőrzőlista a választott névhez

| # | Lépés | Hol |
|---|---|---|
| 1 | Pontos és hangzásbeli (fonetikus) védjegykeresés a 9-es (hardver/szoftver) és 42-es osztályban | [USPTO](https://tmsearch.uspto.gov), [TMview](https://www.tmdn.org/tmview), [WIPO Brand DB](https://branddb.wipo.int) |
| 2 | Handle-ek: x.com, instagram.com, tiktok.com/@, youtube.com/@, reddit.com/r/ és /user/ | Böngészőben, bejelentkezve, vagy egy namechk-típusú eszközzel |
| 3 | Egynevű Google- és Bing-keresés idézőjelben, magyar és német találatokkal együtt | google.com, bing.com |
| 4 | Közösségi és hobbipiacok: Kickstarter, Tindie, Etsy, r/MechanicalKeyboards, DriveThruRPG (D&D név esetén) | az oldalak saját keresője |
| 5 | Domain újraellenőrzés közvetlenül vásárlás előtt (prémium vagy fenntartott név is mutathat „szabad”-ot) | egy regisztrátor keresője |
| 6 | Hangos teszt: 3-4 embernek kimondani, és megnézni, le tudják-e írni | barátok, kollégák |

## Konklúzió

A kutatás legfontosabb tanulsága, hogy 2026-ban **a „szép”, rövid kitalált név szinte mindig foglalt**, a szabad nevek pedig vagy hosszabbak, vagy ritkább morfémákra épülnek. Ebben a helyzetben a jelentéssel bíró összetételek (Nonagrid, Commitstroke, Keycantation) jobban teljesítenek, mint az absztrakt hangsorok: ugyanolyan tiszták, de megmagyarázzák magukat. Ez egy hobbiprojektnél, ahol nincs marketingkeret, döntő előny.

A második tanulság gyakorlati: a domainek és a GitHub név csak pillanatfelvételek. Ha a felhasználó dönt, érdemes **még aznap lefoglalni a .com-ot, a GitHub szervezetet és a fő handle-öket**, mielőtt az ellenőrzőlista többi pontját végigviszi. A védjegykeresés ettől még elengedhetetlen marad, mert ez az egyetlen kockázat, amelyet a kutatás egyáltalán nem tudott mérni.
