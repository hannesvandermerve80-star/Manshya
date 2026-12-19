/**
 * ATM screen languages. Keys are the English text itself, so a missing translation shows English, never a blank or a
 * key. Each ATM lists the languages it offers (ATMs → Languages; English always). The customer chooses on the start
 * screen; the choice ends with the session.
 *
 * Status: English is the source. French, Portuguese and Afrikaans are complete for the strings below. Bemba, Nyanja and
 * isiZulu are drafts (`draft: true`): a native speaker must review them before an ATM offers them. Messages that come
 * from the bank's server (errors, limits) stay in English for now.
 */
export type Lang = 'en' | 'fr' | 'pt' | 'af' | 'bem' | 'ny' | 'zu'
export const LANGUAGES: Record<Lang, { name: string; native: string; draft?: boolean }> = {
  en: { name: 'English', native: 'English' },
  fr: { name: 'French', native: 'Français' },
  pt: { name: 'Portuguese', native: 'Português' },
  af: { name: 'Afrikaans', native: 'Afrikaans' },
  bem: { name: 'Bemba', native: 'Ichibemba', draft: true },
  ny: { name: 'Nyanja', native: 'Chinyanja', draft: true },
  zu: { name: 'isiZulu', native: 'isiZulu', draft: true },
}
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && v in LANGUAGES

// Columns: fr, pt, af, bem, ny, zu.
const T: Record<string, [string, string, string, string, string, string]> = {
  'Choose language': ['Choisir la langue', 'Escolher idioma', 'Kies taal', 'Saleni ululimi', 'Sankhani chiyankhulo', 'Khetha ulimi'],
  'Available now': ['Disponible', 'Disponível', 'Nou beskikbaar', 'Napapo nomba', 'Zilipo tsopano', 'Kuyatholakala manje'],
  'SCAN WITH THE MANSHYA APP': ["SCANNEZ AVEC L'APPLICATION MANSHYA", 'DIGITALIZE COM A APP MANSHYA', 'SKANDEER MET DIE MANSHYA-TOEP', 'SKANINI NE APP YA MANSHYA', 'SKANANI NDI APP YA MANSHYA', 'SKENA NGE-APP YAKWA-MANSHYA'],
  'SECURE SELF-SERVICE BANKING': ['BANQUE EN LIBRE-SERVICE SÉCURISÉE', 'BANCO SELF-SERVICE SEGURO', 'VEILIGE SELFDIENS-BANKDIENS', 'UKUBANKA KWA MWINE UKWACINGILILWA', 'KUBANKA KODZICHITIRA NOKHA KOTETEZEKA', 'UKUBHANGA OKUZIKHETHELA OKUVIKELEKILE'],
  'Ready when you are.': ['Prêt quand vous l’êtes.', 'Pronto quando estiver.', 'Gereed wanneer jy is.', 'Twaipekanya ilyo mwaipekanya.', 'Takonzeka mukakonzeka.', 'Silungile uma ulungile.'],
  'Open the app, go to Transact, then Use an ATM. Scan this code and approve with your password. No card or PIN needed.': [
    "Ouvrez l'application, allez dans Transactions, puis Utiliser un DAB. Scannez ce code et approuvez avec votre mot de passe. Ni carte ni code PIN.",
    'Abra a app, vá a Transacionar e depois Usar um ATM. Digitalize este código e aprove com a sua palavra-passe. Sem cartão nem PIN.',
    "Maak die toep oop, gaan na Transaksies, dan Gebruik 'n OTM. Skandeer hierdie kode en keur goed met jou wagwoord. Geen kaart of PIN nodig nie.",
    'Isukeni app, ingileni mu Transact, elyo Use an ATM. Skanini iyi code no kusuminisha ne password yenu. Tamulekabila kadi nangu PIN.',
    'Tsegulani app, pitani ku Transact, kenako Use an ATM. Skanani code iyi ndi kuvomereza ndi password yanu. Simufunikira kadi kapena PIN.',
    'Vula i-app, uye ku-Transact, bese u-Use an ATM. Skena le khodi bese uyavuma ngephasiwedi yakho. Akudingeki ikhadi noma i-PIN.'],
  'I have a Cash Send code': ["J'ai un code Cash Send", 'Tenho um código Cash Send', "Ek het 'n Cash Send-kode", 'Nkwete code ya Cash Send', 'Ndili ndi code ya Cash Send', 'Nginekhodi ye-Cash Send'],
  'Need help?': ["Besoin d'aide ?", 'Precisa de ajuda?', 'Hulp nodig?', 'Mulefwaya ubwafwilisho?', 'Mukufuna thandizo?', 'Udinga usizo?'],
  'Cardless banking': ['Banque sans carte', 'Banco sem cartão', 'Kaartlose bankdienste', 'Ukubanka ukwabula kadi', 'Kubanka popanda kadi', 'Ukubhanga ngaphandle kwekhadi'],
  'Use the Manshya app': ["Utilisez l'application Manshya", 'Use a app Manshya', 'Gebruik die Manshya-toep', 'Bomfyeni app ya Manshya', 'Gwiritsani ntchito app ya Manshya', 'Sebenzisa i-app yakwa-Manshya'],
  'WELCOME BACK': ['BON RETOUR', 'BEM-VINDO DE VOLTA', 'WELKOM TERUG', 'MWAISENI NAKABILI', 'TAKULANDIRANINSO', 'SIYAKWAMUKELA FUTHI'],
  'What would you like to do, {name}?': ['Que souhaitez-vous faire, {name} ?', 'O que pretende fazer, {name}?', 'Wat wil jy doen, {name}?', 'Cinshi mulefwaya ukucita, {name}?', 'Mukufuna kuchita chiyani, {name}?', 'Ufuna ukwenzani, {name}?'],
  'AVAILABLE BALANCE': ['SOLDE DISPONIBLE', 'SALDO DISPONÍVEL', 'BESKIKBARE SALDO', 'INDALAMA ISHISHALA', 'NDALAMA ZOMWE ZILIPO', 'IBHALANSI ETHOLAKALAYO'],
  'Cash withdrawal': ["Retrait d'espèces", 'Levantamento', 'Kontantonttrekking', 'Ukufumya indalama', 'Kutulutsa ndalama', 'Ukukhipha imali'],
  'Cash deposit': ["Dépôt d'espèces", 'Depósito em numerário', 'Kontantdeposito', 'Ukubika indalama', 'Kuika ndalama', 'Ukufaka imali'],
  'Balance inquiry': ['Consultation du solde', 'Consulta de saldo', 'Saldonavraag', 'Ukumona indalama', 'Kuona ndalama zanu', 'Ukubheka ibhalansi'],
  'Mini statement': ['Mini-relevé', 'Mini-extrato', 'Mini-staat', 'Ifyacitika ifinono', 'Zochitika zaposachedwa', 'Isitatimende esifushane'],
  'Send money': ["Envoyer de l'argent", 'Enviar dinheiro', 'Stuur geld', 'Ukutuma indalama', 'Kutumiza ndalama', 'Thumela imali'],
  'Help & assistance': ['Aide et assistance', 'Ajuda e assistência', 'Hulp en bystand', 'Ubwafwilisho', 'Thandizo', 'Usizo'],
  'Secure session': ['Session sécurisée', 'Sessão segura', 'Veilige sessie', 'Inshita iyacingililwa', 'Gawo lotetezeka', 'Iseshini evikelekile'],
  'Which currency would you like?': ['Quelle devise souhaitez-vous ?', 'Que moeda pretende?', 'Watter geldeenheid wil jy hê?', 'Ni ndalama nshi mulefwaya?', 'Mukufuna ndalama yanji?', 'Ufuna yiphi imali?'],
  'EXCHANGE RATE APPLIES': ['TAUX DE CHANGE APPLIQUÉ', 'APLICA-SE TAXA DE CÂMBIO', 'WISSELKOERS GELD', 'MUTENGO WA KUSHINTANA ULABOMBA', 'MTENGO WOSINTHANITSA UGWIRA NTCHITO', 'KUSEBENZA IZINGA LOKUSHINTSHA'],
  'YOUR CURRENCY': ['VOTRE DEVISE', 'A SUA MOEDA', 'JOU GELDEENHEID', 'INDALAMA YENU', 'NDALAMA YANU', 'IMALI YAKHO'],
  'We never change the currency for you. Choose another currency yourself if the one you want is not available.': [
    "Nous ne changeons jamais la devise à votre place. Choisissez vous-même une autre devise si celle que vous voulez n'est pas disponible.",
    'Nunca mudamos a moeda por si. Escolha outra moeda se a que pretende não estiver disponível.',
    'Ons verander nooit die geldeenheid vir jou nie. Kies self ’n ander geldeenheid as die een wat jy wil hê nie beskikbaar is nie.',
    'Tatwakwalula indalama pa mulandu wenu. Saleni indalama imbi nga ilyo mulefwaya tailipo.',
    'Sitisintha ndalama m’malo mwanu. Sankhani ndalama ina nokha ngati imene mukufuna palibe.',
    'Asisoze siyishintshe imali esikhundleni sakho. Zikhethele enye imali uma leyo oyifunayo ingatholakali.'],
  'How much would you like?': ['Quel montant souhaitez-vous ?', 'Quanto pretende?', 'Hoeveel wil jy hê?', 'Ni shinga mulefwaya?', 'Mukufuna zingati?', 'Ufuna malini?'],
  'OTHER AMOUNT': ['AUTRE MONTANT', 'OUTRO VALOR', 'ANDER BEDRAG', 'INDALAMA SHIMBI', 'NDALAMA ZINA', 'ENYE IMALI'],
  'Daily limit': ['Limite quotidienne', 'Limite diário', 'Daaglikse limiet', 'Ubulingo bwa bushiku', 'Malire a tsiku', 'Umkhawulo wosuku'],
  'Please wait…': ['Veuillez patienter…', 'Aguarde…', 'Wag asseblief…', 'Mukwai cindikeni…', 'Chonde dikirani…', 'Sicela ulinde…'],
  'Choose your notes': ['Choisissez vos billets', 'Escolha as suas notas', 'Kies jou note', 'Saleni ama noti yenu', 'Sankhani manoti anu', 'Khetha amanothi akho'],
  'Which notes would you like?': ['Quels billets souhaitez-vous ?', 'Que notas pretende?', 'Watter note wil jy hê?', 'Ni ma noti nshi mulefwaya?', 'Mukufuna manoti ati?', 'Ufuna amaphi amanothi?'],
  'Choose my own': ['Choisir moi-même', 'Escolher eu', 'Kies self', 'Ndesala nemwine', 'Ndisankha ndekha', 'Ngizozikhethela'],
  'Use these notes': ['Utiliser ces billets', 'Usar estas notas', 'Gebruik hierdie note', 'Bomfyeni aya ma noti', 'Gwiritsani manoti awa', 'Sebenzisa lawa manothi'],
  'See rate, fees and total': ['Voir le taux, les frais et le total', 'Ver taxa, comissões e total', 'Sien koers, fooie en totaal', 'Moneni umutengo, ifya kulipila ne fyonse', 'Onani mtengo, zolipiritsa ndi zonse', 'Bona izinga, izindleko nesamba'],
  'Everything look right?': ['Tout est correct ?', 'Está tudo certo?', 'Lyk alles reg?', 'Fyonse filingile?', 'Zonse zili bwino?', 'Konke kulungile?'],
  'This is exactly what you get and what we take from your account. Nothing moves until you confirm.': [
    'Voici exactement ce que vous recevez et ce que nous prélevons sur votre compte. Rien ne bouge tant que vous ne confirmez pas.',
    'Isto é exatamente o que recebe e o que debitamos da sua conta. Nada é movimentado até confirmar.',
    'Dit is presies wat jy kry en wat ons van jou rekening neem. Niks beweeg voordat jy bevestig nie.',
    'Ici e fyo mulepoka ne fyo tulefumya mu akaunti yenu. Tapali icilecitika mpaka musuminishe.',
    'Izi ndi zomwe mulandire ndi zomwe titenge mu akaunti yanu. Palibe chomwe chichitike mpaka mutavomereza.',
    'Yilokhu ozokuthola nalokho esikuthatha ku-akhawunti yakho. Akukho okuhambayo uze uqinisekise.'],
  'Withdrawal summary': ['Résumé du retrait', 'Resumo do levantamento', 'Opsomming van onttrekking', 'Ifyo mulefumya', 'Chidule cha kutulutsa', 'Isifinyezo sokukhipha'],
  'From account': ['Du compte', 'Da conta', 'Van rekening', 'Ukufuma kuli akaunti', 'Kuchokera ku akaunti', 'Kusuka ku-akhawunti'],
  'You get': ['Vous recevez', 'Recebe', 'Jy kry', 'Mulepoka', 'Mulandira', 'Uthola'],
  'Your notes': ['Vos billets', 'As suas notas', 'Jou note', 'Ama noti yenu', 'Manoti anu', 'Amanothi akho'],
  'Exchange rate': ['Taux de change', 'Taxa de câmbio', 'Wisselkoers', 'Umutengo wa kushintana', 'Mtengo wosinthanitsa', 'Izinga lokushintsha'],
  'Cost of the notes': ['Coût des billets', 'Custo das notas', 'Koste van die note', 'Umutengo wa ma noti', 'Mtengo wa manoti', 'Izindleko zamanothi'],
  'Exchange fee': ['Frais de change', 'Comissão de câmbio', 'Wisselfooi', 'Ifya kulipila pa kushintana', 'Zolipiritsa zosinthanitsa', 'Imali yokushintsha'],
  'ATM fee': ['Frais DAB', 'Comissão ATM', 'OTM-fooi', 'Ifya kulipila pa ATM', 'Zolipiritsa za ATM', 'Imali ye-ATM'],
  'Total debit': ['Total débité', 'Total debitado', 'Totale debiet', 'Fyonse ifilefumishiwa', 'Zonse zotengedwa', 'Isamba esithathwayo'],
  'Confirm & withdraw': ['Confirmer et retirer', 'Confirmar e levantar', 'Bevestig en onttrek', 'Suminisheni no kufumya', 'Vomerezani ndi kutulutsa', 'Qinisekisa bese ukhipha'],
  'Get a new quote': ['Obtenir une nouvelle offre', 'Obter nova cotação', "Kry 'n nuwe kwotasie", 'Pokeni umutengo upya', 'Pezani mtengo watsopano', 'Thola isilinganiso esisha'],
  'Cancel transaction': ["Annuler l'opération", 'Cancelar operação', 'Kanselleer transaksie', 'Lekeni ifyo mulecita', 'Lekani zochitikazi', 'Khansela okwenziwayo'],
  'Counting your cash…': ['Comptage de vos espèces…', 'A contar o seu dinheiro…', 'Jou kontant word getel…', 'Tulependa indalama shenu…', 'Tikuwerenga ndalama zanu…', 'Sibala imali yakho…'],
  'Please wait. Do not walk away from the machine.': ['Veuillez patienter. Ne vous éloignez pas de la machine.', 'Aguarde. Não se afaste da máquina.', 'Wag asseblief. Moenie van die masjien af wegstap nie.', 'Mukwai cindikeni. Mwiya ukutali ne cuma.', 'Chonde dikirani. Musachoke pa makina.', 'Sicela ulinde. Ungasuki emshinini.'],
  'Please take your cash.': ['Veuillez prendre vos espèces.', 'Retire o seu dinheiro.', 'Neem asseblief jou kontant.', 'Mukwai buleni indalama shenu.', 'Chonde tengani ndalama zanu.', 'Sicela uthathe imali yakho.'],
  'I have taken my cash': ["J'ai pris mes espèces", 'Já retirei o meu dinheiro', 'Ek het my kontant geneem', 'Nabula indalama shandi', 'Ndatenga ndalama zanga', 'Sengiyithathile imali yami'],
  'Your account balance': ['Solde de votre compte', 'Saldo da sua conta', 'Jou rekeningsaldo', 'Indalama ishele mu akaunti yenu', 'Ndalama mu akaunti yanu', 'Ibhalansi ye-akhawunti yakho'],
  'Get a receipt': ['Obtenir un reçu', 'Obter recibo', "Kry 'n kwitansie", 'Pokeni risiti', 'Pezani risiti', 'Thola irisidi'],
  'Back to main menu': ['Retour au menu principal', 'Voltar ao menu principal', 'Terug na hoofkieslys', 'Bweleleni ku menu', 'Bwererani ku menyu', 'Buyela kumenyu enkulu'],
  'Recent transactions': ['Opérations récentes', 'Operações recentes', 'Onlangse transaksies', 'Ifyacitika nomba line', 'Zochitika zaposachedwa', 'Okwenziwe muva'],
  'Would you like a receipt?': ['Souhaitez-vous un reçu ?', 'Pretende um recibo?', "Wil jy 'n kwitansie hê?", 'Mulefwaya risiti?', 'Mukufuna risiti?', 'Ufuna irisidi?'],
  'We can print one for you.': ['Nous pouvons en imprimer un.', 'Podemos imprimir um.', 'Ons kan een vir jou druk.', 'Kuti twamipulintila.', 'Tikhoza kukusindikizirani.', 'Singakuphrintela yona.'],
  'Print receipt': ['Imprimer le reçu', 'Imprimir recibo', 'Druk kwitansie', 'Pulinteni risiti', 'Sindikizani risiti', 'Phrinta irisidi'],
  'No thanks': ['Non merci', 'Não, obrigado', 'Nee dankie', 'Awe natotela', 'Ayi zikomo', 'Cha ngiyabonga'],
  'Thank you for banking with Manshya.': ["Merci d'avoir choisi Manshya.", 'Obrigado por usar o Manshya.', 'Dankie dat jy by Manshya bank.', 'Natotela pa kubanka na Manshya.', 'Zikomo pobanka ndi Manshya.', 'Siyabonga ngokubhanga ne-Manshya.'],
  'Are you still there?': ['Êtes-vous toujours là ?', 'Ainda está aí?', 'Is jy nog daar?', 'Mucilipo?', 'Mudakalipo?', 'Usekhona?'],
  'I am still here': ['Je suis toujours là', 'Ainda estou aqui', 'Ek is nog hier', 'Ndicilipo', 'Ndidakalipo', 'Ngisekhona'],
  'Back': ['Retour', 'Voltar', 'Terug', 'Bweleleni', 'Bwererani', 'Emuva'],
  'Larger text': ['Texte plus grand', 'Texto maior', 'Groter teks', 'Amalembo ayakulu', 'Zilembo zazikulu', 'Umbhalo omkhulu'],
  'Finish': ['Terminer', 'Terminar', 'Klaar', 'Pwisheni', 'Malizani', 'Qeda'],
  'Secure transaction': ['Opération sécurisée', 'Operação segura', 'Veilige transaksie', 'Ifyo mulecita ifyacingililwa', 'Zochitika zotetezeka', 'Okwenziwayo okuvikelekile'],
  'Transaction complete': ['Opération terminée', 'Operação concluída', 'Transaksie voltooi', 'Fyapwa', 'Zatha', 'Okwenziwayo kuqediwe'],
  'Review transaction': ["Vérifier l'opération", 'Rever operação', 'Hersien transaksie', 'Moneni ifyo mulecita', 'Onaninso zochitikazi', 'Buyekeza okwenziwayo'],
  'Cash Send': ['Cash Send', 'Cash Send', 'Cash Send', 'Cash Send', 'Cash Send', 'Cash Send'],
  'Rate and fees held for {n} seconds.': ['Taux et frais garantis pendant {n} secondes.', 'Taxa e comissões garantidas durante {n} segundos.', 'Koers en fooie vir {n} sekondes gehou.', 'Umutengo ne fya kulipila fyaikatwa pa ma sekondi {n}.', 'Mtengo ndi zolipiritsa zasungidwa kwa masekondi {n}.', 'Izinga nezindleko kugcinwe imizuzwana engu-{n}.'],
  'This quote has expired. The rate may have changed.': ['Cette offre a expiré. Le taux a pu changer.', 'Esta cotação expirou. A taxa pode ter mudado.', 'Hierdie kwotasie het verval. Die koers het dalk verander.', 'Uyu mutengo wapwa. Kuti waluka.', 'Mtengo uwu watha. Mwina wasintha.', 'Lesi silinganiso siphelelwe yisikhathi. Izinga lingahle lishintshile.'],
  'STEP {n} OF 4': ['ÉTAPE {n} SUR 4', 'PASSO {n} DE 4', 'STAP {n} VAN 4', 'ICIPANDA {n} PALI 4', 'GAWO {n} MWA 4', 'ISINYATHELO {n} KWEZINGU-4'],
}
const COL: Record<Exclude<Lang, 'en'>, number> = { fr: 0, pt: 1, af: 2, bem: 3, ny: 4, zu: 5 }

/** Translate `text` (its English form) into `lang`, filling {placeholders}. Unknown text stays English. */
export function translate(lang: Lang, text: string, vars: Record<string, string | number> = {}): string {
  const out = lang === 'en' ? text : T[text]?.[COL[lang]] ?? text
  return out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m))
}
/** English strings with a translation, for the coverage test. */
export const TRANSLATED = Object.keys(T)
