import {Component, provideZonelessChangeDetection, signal} from '@angular/core';
import {bootstrapApplication} from '@angular/platform-browser';

type ChatMessage = { role: 'bot' | 'user'; text: string };
type UserProfile = { name: string; email: string };
type AccountMode = 'login' | 'register';

function responseRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function userFromResponse(value: unknown): UserProfile | null {
  const user = responseRecord(responseRecord(value).user);
  return typeof user.name === 'string' && typeof user.email === 'string'
    ? { name: user.name, email: user.email }
    : null;
}

function errorFromResponse(value: unknown, fallback: string): string {
  const error = responseRecord(value).error;
  return typeof error === 'string' ? error : fallback;
}

@Component({selector:'tm-root',templateUrl:'./inicio.html'})
class Inicio {
  marcasMotores = ['Craftsman','LiftMaster','Chamberlain','Genius','Nova','CAME','FAAC','Centurion','Prestige'];
  modelosCenturion = ['D2 Smart','D3','D4','D5 Smart','D6 Smart','D7','D8','D9','D10 Smart','D10 Turbo Smart'];
  configuracionInicial = [
    { titulo:'Límites de carrera', detalle:'Verifique los puntos de apertura y cierre siguiendo el manual de su modelo.', paginaGuia:7, seccionGuia:'Límites de carrera · pág. 7' },
    { titulo:'Controles remotos', detalle:'Revise el registro y la respuesta de los controles compatibles.', paginaGuia:8, seccionGuia:'Programar controles remotos · pág. 8' },
    { titulo:'Sensores', detalle:'Compruebe su alineación y funcionamiento; no anule dispositivos de seguridad.', paginaGuia:3, seccionGuia:'Sensores IR · págs. 3–6' },
    { titulo:'Botonera', detalle:'Confirme que la botonera compatible responda según las indicaciones del fabricante.', paginaGuia:9, seccionGuia:'Botonera · págs. 9–11' },
    { titulo:'Salida auxiliar de 24 V', detalle:'Verifique el voltaje y el consumo permitido antes de conectar accesorios.', paginaGuia:1, seccionGuia:'Guía general; no especifica la salida de 24 V' },
    { titulo:'Componentes', detalle:'Confirme que los accesorios y componentes sean compatibles con el modelo.', paginaGuia:1, seccionGuia:'Vista general del equipo · pág. 1' }
  ];
  centurionModelosAbiertos=signal(false);
  modeloCenturion=signal('');
  paginaActual=signal<'catalogo'|'configuracion'>('catalogo');
  modeloConfiguracion=signal('');
  tiposMotores = [
    { nombre:'Cremallera', descripcion:'Para portones corredizos con riel dentado.', imagen:'images/cremallera.svg' },
    { nombre:'Cadena', descripcion:'Arrastre por cadena para portones corredizos.', imagen:'images/cadena.svg' },
    { nombre:'Pistones', descripcion:'Actuadores para portones abatibles.', imagen:'images/pistones.svg' },
    { nombre:'Barrera', descripcion:'Brazo para controlar accesos vehiculares.', imagen:'images/barrera.svg' }
  ];
  servicios = [
    ['Automatización','Instalación de motores para portones corredizos o abatibles.','M2 20V4h20v16M6 6v14m4-14v14m4-14v14m4-14v14M2 17h20'],
    ['Reparación','Revisión de fallas de apertura, cierre o respuesta del motor.','M14 6l4 4 4-4a6 6 0 0 1-8 8L6 22l-4-4 8-8a6 6 0 0 1 8-8Z'],
    ['Controles y accesorios','Configuración de controles remotos, botoneras y sensores.','M4 5Q12 -2 20 5M7 8Q12 4 17 8M9 11h6v11H9zM12 14v1M12 18v1']
  ];
  preguntasFrecuentes = [
    { pregunta:'¿Qué tipo de portón tengo?', respuesta:'Un portón corredizo se desplaza hacia un lado. Un portón abatible gira sobre bisagras.', claves:['tipo de porton','corredizo','abatible','que porton'] },
    { pregunta:'¿Qué información necesito para cotizar?', respuesta:'Indique su cantón, el tipo de portón y, si las conoce, sus medidas. Para una reparación, describa la falla y el modelo del motor.', claves:['cotizar','cotizacion','medidas','informacion','reparacion'] },
    { pregunta:'¿Cómo comparto mi solicitud?', respuesta:'Pulse «Cotizar», complete los datos y copie el mensaje para enviarlo por su canal de contacto habitual.', claves:['compartir','mensaje','enviar','solicitud'] },
    { pregunta:'¿Cómo pago por SINPE Móvil?', respuesta:'Confirme primero el monto de su servicio y luego transfiera al número indicado en la sección de pagos. La confirmación del pago debe verificarse por separado.', claves:['sinpe','transferencia','sms'] },
    { pregunta:'¿Cómo pago con tarjeta?', respuesta:'Después de confirmar su cotización, solicite un enlace seguro de pago. Ingrese su tarjeta únicamente en el checkout hospedado de Tilopay; este sitio no solicita ni almacena datos de tarjeta.', claves:['tarjeta','visa','mastercard','credito','debito','pago'] },
    { pregunta:'¿Qué marcas y tipos de motor tienen?', respuesta:'Puede elegir entre Craftsman, LiftMaster, Chamberlain, Genius, Nova, CAME, FAAC, Centurion y Prestige. El catálogo incluye cremallera, cadena, pistones y barrera.', claves:['marca de motor','marcas de motor','mecanismo','cremallera','cadena','pistones','barrera'] }
  ];
  seleccion=0;
  mensaje='';
  estado=signal('');
  usuario=signal<UserProfile|null>(null);
  modoAuth=signal<AccountMode>('login');
  authMessage=signal('');
  chatAbierto=signal(false);
  mensajesChat=signal<ChatMessage[]>([]);
  constructor(){
    this.sincronizarPaginaDesdeHash();
    window.addEventListener('popstate',()=>this.sincronizarPaginaDesdeHash());
    void this.cargarSesion();
  }
  sincronizarPaginaDesdeHash(){
    const [ruta,consulta='']=location.hash.split('?');
    const modelo=new URLSearchParams(consulta).get('modelo')??'';
    if(ruta==='#configuracion'&&this.modelosCenturion.includes(modelo)){
      this.modeloConfiguracion.set(modelo);
      this.paginaActual.set('configuracion');
      return;
    }
    this.paginaActual.set('catalogo');
  }
  abrirConfiguracionMotor(modelo:string){
    this.modeloConfiguracion.set(modelo);
    this.paginaActual.set('configuracion');
    history.pushState(null,'',`#configuracion?modelo=${encodeURIComponent(modelo)}`);
    window.scrollTo(0,0);
  }
  volverAlCatalogo(){
    this.paginaActual.set('catalogo');
    history.pushState(null,'','#motores');
    window.scrollTo(0,0);
  }
  cambiarModeloConfiguracion(e:Event){
    const select=e.currentTarget;
    if(select instanceof HTMLSelectElement&&this.modelosCenturion.includes(select.value)){
      this.modeloConfiguracion.set(select.value);
      history.replaceState(null,'',`#configuracion?modelo=${encodeURIComponent(select.value)}`);
    }
  }
  async cargarSesion(){
    try {
      const response=await fetch('/api/auth/me',{credentials:'include'});
      const data:unknown=await response.json();
      if(!response.ok)throw new Error(errorFromResponse(data,'No se pudo verificar la sesión.'));
      this.usuario.set(userFromResponse(data));
    } catch {
      this.authMessage.set('No se pudo contactar al servidor de cuentas. Revise que el backend esté iniciado.');
    }
  }
  abrir(i:number,d:HTMLDialogElement){
    d.querySelector<HTMLSelectElement>('select[name="servicio"]')!.selectedIndex=i;
    const marca=d.querySelector<HTMLSelectElement>('select[name="marca"]');
    const mecanismo=d.querySelector<HTMLSelectElement>('select[name="mecanismo"]');
    const modelo=d.querySelector<HTMLInputElement>('input[name="modelo"]');
    const nombre=d.querySelector<HTMLInputElement>('input[name="nombre"]');
    const correo=d.querySelector<HTMLInputElement>('input[name="correo"]');
    if(marca)marca.value='';
    if(mecanismo)mecanismo.value='';
    if(modelo)modelo.value='';
    if(nombre)nombre.value=this.usuario()?.name??'';
    if(correo)correo.value=this.usuario()?.email??'';
    this.seleccion=i; this.mensaje=''; this.estado.set(''); d.showModal();
  }
  abrirCuenta(d:HTMLDialogElement){
    this.authMessage.set('');
    this.modoAuth.set('login');
    d.showModal();
  }
  cambiarModoAuth(mode:AccountMode,form:HTMLFormElement){
    this.modoAuth.set(mode);
    this.authMessage.set('');
    form.reset();
  }
  async enviarAuth(e:Event,form:HTMLFormElement,d:HTMLDialogElement){
    e.preventDefault();
    const values=new FormData(form);
    const password=String(values.get('password')??'');
    if(this.modoAuth()==='register'&&password!==String(values.get('confirmPassword')??'')){
      this.authMessage.set('Las contraseñas no coinciden.');
      return;
    }
    const payload=this.modoAuth()==='register'
      ?{name:String(values.get('name')??''),email:String(values.get('email')??''),password}
      :{email:String(values.get('email')??''),password};
    const submit=form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if(submit)submit.disabled=true;
    this.authMessage.set('Procesando...');
    try {
      const response=await fetch(`/api/auth/${this.modoAuth()==='register'?'register':'login'}`,{
        method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
      });
      const data:unknown=await response.json();
      if(!response.ok)throw new Error(errorFromResponse(data,'No se pudo acceder a la cuenta.'));
      const user=userFromResponse(data);
      if(!user)throw new Error('El servidor devolvió una respuesta de cuenta inválida.');
      this.usuario.set(user);
      this.authMessage.set('');
      form.reset();
      d.close();
    } catch(error) {
      this.authMessage.set(error instanceof Error?error.message:'No se pudo acceder a la cuenta.');
    } finally {
      if(submit)submit.disabled=false;
    }
  }
  async cerrarSesion(d:HTMLDialogElement){
    this.authMessage.set('Cerrando sesión...');
    try {
      const response=await fetch('/api/auth/logout',{method:'POST',credentials:'include'});
      const data:unknown=await response.json();
      if(!response.ok)throw new Error(errorFromResponse(data,'No se pudo cerrar la sesión.'));
      this.usuario.set(null);
      this.authMessage.set('');
      d.close();
    } catch(error) {
      this.authMessage.set(error instanceof Error?error.message:'No se pudo cerrar la sesión.');
    }
  }
  mostrarModelosCenturion(){
    this.modeloCenturion.set('');
    this.centurionModelosAbiertos.set(true);
  }
  seleccionarModeloCenturion(e:Event){
    if(e.currentTarget instanceof HTMLSelectElement)this.modeloCenturion.set(e.currentTarget.value);
  }
  seleccionarMotor(marca:string,mecanismo:string,d:HTMLDialogElement,modelo=''){
    this.abrir(0,d);
    d.querySelector<HTMLSelectElement>('select[name="marca"]')!.value=marca;
    d.querySelector<HTMLSelectElement>('select[name="mecanismo"]')!.value=mecanismo;
    d.querySelector<HTMLInputElement>('input[name="modelo"]')!.value=modelo;
  }
  alternarChat(){ this.chatAbierto.update(abierto=>!abierto); }
  enviarPregunta(e:Event,input:HTMLInputElement){
    e.preventDefault();
    const pregunta=input.value.trim();
    if(!pregunta)return;
    this.preguntar(pregunta);
    input.value='';
  }
  preguntar(pregunta:string){
    const normalizada=pregunta.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const faq=this.preguntasFrecuentes.find(item=>item.claves.some(clave=>normalizada.includes(clave)));
    const respuesta=faq?.respuesta ?? 'No tengo información suficiente para responder esa consulta. Puedo orientarle sobre servicios, motores, cotizaciones y formas de pago. También puede seleccionar «Cotizar» para describir su caso.';
    this.mensajesChat.update(mensajes=>[...mensajes,{role:'user',text:pregunta},{role:'bot',text:respuesta}]);
  }
  preparar(e:Event,f:HTMLFormElement){
    e.preventDefault();
    const datos=new FormData(f);
    const marca=datos.get('marca');
    const mecanismo=datos.get('mecanismo');
    const modelo=String(datos.get('modelo')??'').trim();
    const motor=marca&&mecanismo?` También me interesa un motor ${marca} de tipo ${mecanismo}${modelo?`, modelo ${modelo}`:''}.`:'';
    const nombre=String(datos.get('nombre')??'').trim();
    const correo=String(datos.get('correo')??'').trim();
    const contacto=[nombre?`Mi nombre es ${nombre}.`:'',correo?`Mi correo es ${correo}.`: ''].filter(Boolean).join(' ');
    this.mensaje='Hola, TradenMotor 2.00. Quisiera cotizar el servicio de '+datos.get('servicio')+' para un portón '+datos.get('tipo')+' en '+datos.get('zona')+'. '+datos.get('detalle')+motor+(contacto?` ${contacto}`:'');
    this.estado.set('');
  }
  async copiar(t:HTMLTextAreaElement){
    try {await navigator.clipboard.writeText(this.mensaje); this.estado.set('Mensaje copiado. Péguelo en su chat.')}
    catch {t.select();this.estado.set('Seleccione Copiar en su dispositivo.')}
  }
}
bootstrapApplication(Inicio,{providers:[provideZonelessChangeDetection()]}).catch(console.error);
