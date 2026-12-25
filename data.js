export const START = 1500, WIN = 5000, GARAGE = 3; // деньги в тысячах ₽
export const CLASSES = { b:'Бюджет', s:'Седан', j:'Внедорожник', f:'Фургон', sp:'Спорт', p:'Премиум' };
const list = (c, s) => s.split(';').map(x => { const [n, p] = x.split(':'); return { n, p: +p, c }; });
export const CARS = [
  ...list('b','Ока:90;ВАЗ-2107:130;ВАЗ-2109:150;ВАЗ-2114:220;Daewoo Matiz:200;Лада Калина:320;Лада Гранта:480;Renault Logan:450'),
  ...list('s','Волга 3110:180;Лада Приора:380;Hyundai Solaris:850;Kia Rio:880;VW Polo:820;Skoda Octavia:950;Ford Focus:600;Toyota Corolla:1100'),
  ...list('j','Нива:350;УАЗ Патриот:650;Chevrolet Niva:500;Renault Duster:900;Mitsubishi Pajero:1200;Nissan X-Trail:1150;Toyota RAV4:1400;Land Cruiser Prado:1500'),
  ...list('f','УАЗ Буханка:400;ГАЗель:550;Соболь:600;Lada Largus:700;VW Transporter:1300;Ford Transit:1100;Mercedes Vito:1400;Fiat Ducato:950'),
  ...list('sp','Mazda RX-8:700;Toyota Celica:600;Hyundai Coupe:450;Mitsubishi Lancer:550;Subaru Impreza:900;Nissan 350Z:1200;Honda Civic:750;Ford Mustang:1500'),
  ...list('p','Audi A6:900;BMW 5:1100;Mercedes E:1200;Lexus GS:1150;Toyota Camry:1400;Infiniti FX:1000;Volvo XC90:1250;Porsche Cayenne:1500')
];
export const PROBLEMS = [['Всё честно',0],['Всё честно',0],['Перекрашенное крыло',30],['Скрученный пробег',40],['Стучит подвеска',50],['Мёртвый аккумулятор',10],['Ржавые пороги',60],['Жрёт масло',80],['Пинается коробка',120],['Троит двигатель',100],['Утопленник',180],['Проблемы с документами',150],['Лысая резина',30],['Прокуренный салон',15]];
export const TUNES = [['Химчистка',20,60],['Полировка',30,80],['Тонировка',15,35],['Литые диски',70,140],['Музыка с сабом',50,100],['Ксенон',25,55],['Чип-тюнинг',90,180],['Кожаный салон',120,230],['Спойлер',20,30]]; // название, цена, прибавка
// k — множитель цены, c — нужные классы, clean — только без проблем, tune — нужен тюнинг
export const CLIENTS = [
  {n:'Дед-дачник',k:1.45,c:['b','f']},{n:'Таксист',k:1.4,c:['b','s']},{n:'Студент',k:1.5,c:['b','sp']},
  {n:'Многодетный отец',k:1.55,c:['f','s']},{n:'Рыбак',k:1.55,c:['j','f']},{n:'Стритрейсер',k:1.75,c:['sp'],tune:true},
  {n:'Бизнесмен',k:1.7,c:['p'],clean:true},{n:'Блогерша',k:1.75,c:['sp','p'],tune:true},{n:'Дотошный с толщиномером',k:1.85,c:['s','j','p'],clean:true},
  {n:'Курьер',k:1.45,c:['b','f']},{n:'Фермер',k:1.6,c:['j'],},{n:'Берёт не глядя',k:1.25,c:['b','s','j','f','sp','p']}
];
