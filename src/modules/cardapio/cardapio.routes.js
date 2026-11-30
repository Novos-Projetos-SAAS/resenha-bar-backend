import { Router } from 'express';
import cardapioController from './cardapio.controller.js';

const rotasCardapio = Router();

// Rota pública e somente de leitura utilizada pelo QR Code das mesas.
rotasCardapio.get('/', cardapioController.listar);

export default rotasCardapio;
